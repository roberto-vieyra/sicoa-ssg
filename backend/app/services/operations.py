from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import select, update
from sqlalchemy.orm import object_session

from backend.app.core.security import check_scope
from backend.app.db.models import Counter, Oficio, utcnow
from backend.app.schemas import OficioCreate
from backend.app.services.alerts import document_flags
from backend.app.services.audit import log, snapshot
from backend.app.services.calendar import PLAZOS, semaphore
from backend.app.services.calendar_service import BusinessCalendar, add_business_days, load_calendar
from backend.app.services.risk import FIELDS, classify_risk


def serialize(record, reference, calendar=None):
    result = snapshot(record)
    if isinstance(record, Oficio):
        db = object_session(record)
        calendar = calendar or (load_calendar(db) if db is not None else BusinessCalendar())
        result["semaforo"] = semaphore(record, reference, calendar)
        result.update(document_flags(record))
        result["nivel_riesgo_efectivo"] = (
            "ESTANDAR"
            if record.naturaleza == "CC" and not record.requiere_respuesta
            else record.nivel_riesgo
        )
        result.pop("documento_entrada_ruta", None)
        result.pop("acuse_respuesta_ruta", None)
    return result


def conflict(session, model, record_id, reference):
    session.rollback()
    current = session.get(model, record_id)
    raise HTTPException(
        409,
        {
            "message": "Otro usuario modificó este registro. Recargue y revise sus cambios.",
            "current": serialize(current, reference) if current else None,
        },
    )


def mutate(session, record, expected_version, changes, actor, action, reference):
    before = snapshot(record)
    model, record_id = type(record), record.id
    if record.version != expected_version:
        conflict(session, model, record_id, reference)
    changes["version"] = expected_version + 1
    if isinstance(record, Oficio):
        changes["updated_at"] = utcnow()
    result = session.execute(
        update(model)
        .where(model.id == record_id, model.version == expected_version)
        .values(**changes)
        .execution_options(synchronize_session=False)
    )
    if result.rowcount != 1:
        conflict(session, model, record_id, reference)
    session.expire(record)
    log(session, actor, record, action, before=before)
    return record


def create_oficio(session, data: OficioCreate, actor):
    number = session.scalar(
        update(Counter)
        .where(Counter.key == "folio")
        .values(value=Counter.value + 1)
        .returning(Counter.value)
    )
    if number is None or number > 9999:
        raise HTTPException(409, "Se agotó el rango de folios SSG001 a SSG9999.")
    year_key = f"anio:{data.anio}"
    counter = session.get(Counter, year_key)
    if counter is None:
        # El bloqueo del contador global serializa también el alta del contador anual.
        session.add(Counter(key=year_key, value=0))
        session.flush()
    consecutive = session.scalar(
        update(Counter)
        .where(Counter.key == year_key)
        .values(value=Counter.value + 1)
        .returning(Counter.value)
    )
    values = data.model_dump()
    if not data.riesgo_manual:
        values["nivel_riesgo"] = classify_risk(values)
    if data.plazo_tipo in PLAZOS:
        values["fecha_limite_respuesta"] = add_business_days(
            data.fecha_recepcion, PLAZOS[data.plazo_tipo], load_calendar(session).holidays
        )
    record = Oficio(**values, folio_ssg=f"SSG{number:03d}", consecutivo_anual=consecutive)
    session.add(record)
    session.flush()
    log(session, actor, record, "CREACION")
    return record


def validate_patch(record, changes, calendar=BusinessCalendar()):
    # Los documentos históricos pueden carecer de fechas. Un cierre no las inventa.
    rule_fields = {
        "fecha_recepcion",
        "naturaleza",
        "requiere_respuesta",
        "plazo_tipo",
        "fecha_limite_respuesta",
        "plazo_dias_habiles",
    }
    # Un plazo asignado en la guardia corre desde el día del seguimiento.
    # Una edición posterior de datos generales conserva esa fecha acordada.
    if record.plazo_tipo in PLAZOS and all(
        changes.get(key, getattr(record, key)) == getattr(record, key)
        for key in ("plazo_tipo", "fecha_recepcion", "requiere_respuesta", "naturaleza")
    ):
        changes.pop("fecha_limite_respuesta", None)
        changes.pop("plazo_dias_habiles", None)
    if any(getattr(record, key) != changes[key] for key in rule_fields.intersection(changes)):
        merged = {key: getattr(record, key) for key in OficioCreate.model_fields}
        merged.update(changes)
        if (
            "estatus_atencion" not in changes
            and merged["requiere_respuesta"]
            and merged["estatus_atencion"] == "CONOCIMIENTO"
        ):
            merged["estatus_atencion"] = "PENDIENTE"
        if merged["fecha_oficio"] is None:
            merged["fecha_oficio"] = merged["fecha_recepcion"]
        # Un ATENDIDO importado sin fecha puede ajustar su plazo sin falsificar el cierre histórico.
        historical_attended = (
            merged["estatus_atencion"] == "ATENDIDO" and not merged["fecha_atencion"]
        )
        if historical_attended:
            merged["estatus_atencion"] = "PENDIENTE"
        try:
            validated = OficioCreate(**merged)
        except ValidationError as error:
            raise HTTPException(422, str(error)) from error
        for key in rule_fields | {"estatus_atencion"}:
            if key == "estatus_atencion" and historical_attended:
                continue
            changes[key] = getattr(validated, key)
        if validated.plazo_tipo in PLAZOS:
            changes["fecha_limite_respuesta"] = add_business_days(
                validated.fecha_recepcion, PLAZOS[validated.plazo_tipo], calendar.holidays
            )
    if set(changes).intersection((*FIELDS, "nivel_riesgo", "riesgo_manual")) and not changes.get(
        "riesgo_manual", record.riesgo_manual
    ):
        changes["nivel_riesgo"] = classify_risk(record, **changes)
    nullable = {
        "plazo_dias_habiles",
        "fecha_limite_respuesta",
        "nota_atencion",
        "oficio_respuesta_numero",
        "fecha_atencion",
    }
    if any(value is None and key not in nullable for key, value in changes.items()):
        raise HTTPException(422, "No puede vaciar un campo obligatorio.")
    status = changes.get("estatus_atencion", record.estatus_atencion)
    requires = changes.get("requiere_respuesta", record.requiere_respuesta)
    if status == "CONOCIMIENTO" and requires:
        raise HTTPException(422, "Conocimiento no puede requerir respuesta.")
    if (
        status == "ATENDIDO"
        and "estatus_atencion" in changes
        and not changes.get("fecha_atencion", record.fecha_atencion)
    ):
        raise HTTPException(422, "Debe indicar la fecha de atención.")
    return changes


def get_record(db, record_id, user):
    record = db.get(Oficio, record_id)
    if not record:
        raise HTTPException(404, "Oficio no encontrado.")
    check_scope(user, record)
    return record


def scoped_query(user):
    query = select(Oficio)
    if user.role == "Responsable_Area":
        query = query.where(Oficio.area_asignada == user.area)
    return query
