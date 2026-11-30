from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import Field
from sqlalchemy import select

from backend.app.core.security import current_user, get_db, require_dispatcher, require_writer
from backend.app.db.models import Area, DiaInhabil, Oficio, SystemSetting, utcnow
from backend.app.schemas import AreaKey, Email, InputModel
from backend.app.services import outlook_service as outlook
from backend.app.services.alerts import (
    AREAS,
    RISK_LABEL,
    URGENT,
    latest_turn,
    priority_key,
    snoozed,
    summarize,
)
from backend.app.services.audit import log, snapshot
from backend.app.services.calendar import PLAZOS, semaphore
from backend.app.services.calendar_service import add_business_days, load_calendar
from backend.app.services.operations import conflict, get_record, mutate, scoped_query, serialize
from backend.app.services.risk import fold

router = APIRouter(prefix="/api")


class Holiday(InputModel):
    fecha: date
    descripcion: str = Field(min_length=1, max_length=160)
    activo: bool = True


class HolidayPatch(InputModel):
    fecha: date | None = None
    descripcion: str | None = Field(None, min_length=1, max_length=160)
    activo: bool | None = None


class Threshold(InputModel):
    dias_rezago_sin_plazo: int | None = Field(None, ge=1, le=365)
    dias_ventana_sin_plazo_reciente: int | None = Field(None, ge=1, le=365)


class Assignment(InputModel):
    version: int = Field(ge=1)
    plazo_tipo: Literal[
        "HORAS_24", "DIAS_HABILES_2", "DIAS_HABILES_3", "DIAS_HABILES_5", "DIAS_HABILES_10"
    ]


class Snooze(InputModel):
    version: int = Field(ge=1)
    dias_habiles: int = Field(default=1, ge=1, le=365)
    motivo: str = Field(min_length=8, max_length=240)


class Reminder(InputModel):
    area: AreaKey | None = None
    responsable: str | None = Field(None, max_length=500)
    oficio_ids: list[int] | None = Field(None, max_length=9999)


def admin(user=Depends(current_user)):
    if user.role != "Administrador":
        raise HTTPException(403, "Se requiere permiso de Administrador.")
    return user


@router.get("/config/dias-inhabiles")
def holidays(user=Depends(current_user), db=Depends(get_db)):
    return [snapshot(day) for day in db.scalars(select(DiaInhabil).order_by(DiaInhabil.fecha))]


@router.post("/config/dias-inhabiles", status_code=201)
def new_holiday(body: Holiday, user=Depends(admin), db=Depends(get_db)):
    day = DiaInhabil(**body.model_dump())
    db.add(day)
    db.flush()
    log(db, user.username, day, "CREACION")
    db.commit()
    return snapshot(day)


@router.patch("/config/dias-inhabiles/{day_id}")
def change_holiday(day_id: int, body: HolidayPatch, user=Depends(admin), db=Depends(get_db)):
    day = db.get(DiaInhabil, day_id)
    if not day:
        raise HTTPException(404, "Día inhábil no encontrado.")
    changes = body.model_dump(exclude_unset=True)
    if not changes or None in changes.values():
        raise HTTPException(422, "Indique una fecha, descripción o estado válido.")
    before = snapshot(day)
    for key, value in changes.items():
        setattr(day, key, value)
    db.flush()
    log(db, user.username, day, "EDICION", before=before)
    db.commit()
    return snapshot(day)


@router.delete("/config/dias-inhabiles/{day_id}", status_code=204)
def delete_holiday(day_id: int, user=Depends(admin), db=Depends(get_db)):
    day = db.get(DiaInhabil, day_id)
    if not day:
        raise HTTPException(404, "Día inhábil no encontrado.")
    log(db, user.username, day, "BAJA", before=snapshot(day), after={})
    db.delete(day)
    db.commit()
    return Response(status_code=204)


@router.get("/config/alertas")
def settings(user=Depends(admin), db=Depends(get_db)):
    return {
        "dias_rezago_sin_plazo": load_calendar(db).backlog_days,
        "dias_ventana_sin_plazo_reciente": load_calendar(db).recent_days,
    }


@router.patch("/config/alertas")
def change_threshold(body: Threshold, user=Depends(admin), db=Depends(get_db)):
    for key, value in body.model_dump(exclude_none=True).items():
        setting = db.get(SystemSetting, key)
        before = snapshot(setting)
        setting.value = str(value)
        db.flush()
        log(db, user.username, setting, "EDICION", before=before)
    db.commit()
    return body


@router.get("/alertas/resumen")
def overview(
    request: Request, detalle: bool = True, user=Depends(current_user), db=Depends(get_db)
):
    reference = request.app.state.settings.today()
    data = summarize(
        db.scalars(scoped_query(user).order_by(Oficio.id.desc())),
        reference,
        load_calendar(db),
        [user.area] if user.role == "Responsable_Area" else AREAS,
        detalle,
    )
    return {**data, "fecha_referencia": reference, "ultimo_turno_urgente": latest_turn(db, user)}


@router.post("/oficios/{record_id}/asignar-plazo")
def assign_term(
    record_id: int,
    body: Assignment,
    request: Request,
    user=Depends(current_user),
    db=Depends(get_db),
):
    record = get_record(db, record_id, user)
    require_writer(user, record)
    today = request.app.state.settings.today()
    if body.version != record.version:
        conflict(db, Oficio, record_id, today)
    if not record.requiere_respuesta or record.estatus_atencion in {"ATENDIDO", "CANCELADO"}:
        raise HTTPException(
            422, "Solo los oficios activos que requieren respuesta admiten un plazo."
        )
    days = PLAZOS[body.plazo_tipo]
    changes = {
        "plazo_tipo": body.plazo_tipo,
        "plazo_dias_habiles": days,
        "fecha_limite_respuesta": add_business_days(today, days, load_calendar(db).holidays),
    }
    mutate(db, record, body.version, changes, user.username, "ASIGNACION_PLAZO", today)
    db.commit()
    return serialize(record, today)


@router.post("/oficios/{record_id}/posponer-alerta")
def postpone(
    record_id: int, body: Snooze, request: Request, user=Depends(current_user), db=Depends(get_db)
):
    record = get_record(db, record_id, user)
    require_writer(user, record)
    today = request.app.state.settings.today()
    calendar = load_calendar(db)
    if body.version != record.version:
        conflict(db, Oficio, record.id, today)
    if (
        not record.requiere_respuesta
        or record.estatus_atencion in {"ATENDIDO", "CANCELADO"}
        or (
            record.fecha_limite_respuesta
            and semaphore(record, today, calendar)["codigo"] not in URGENT
        )
    ):
        raise HTTPException(422, "Este oficio no tiene una alerta de seguimiento.")
    until = add_business_days(today, body.dias_habiles, calendar.holidays)
    mutate(
        db,
        record,
        body.version,
        {"alerta_pospuesta_hasta": until, "alerta_pospuesta_motivo": body.motivo},
        user.username,
        "ALERTA_POSPUESTA",
        today,
    )
    db.commit()
    return serialize(record, today)


class CloseTracking(InputModel):
    version: int = Field(ge=1)
    accion: Literal["CC", "ARCHIVAR"]


@router.post("/oficios/{record_id}/sin-seguimiento")
def close_tracking(
    record_id: int,
    body: CloseTracking,
    request: Request,
    user=Depends(current_user),
    db=Depends(get_db),
):
    record = get_record(db, record_id, user)
    require_dispatcher(user)
    today = request.app.state.settings.today()
    if record.version != body.version:
        conflict(db, Oficio, record_id, today)
    if (
        record.naturaleza != "ORIGINAL"
        or not record.requiere_respuesta
        or record.fecha_limite_respuesta
        or record.estatus_atencion in {"ATENDIDO", "CANCELADO"}
    ):
        raise HTTPException(422, "Esta acción requiere un original activo sin plazo.")
    changes = {
        "requiere_respuesta": False,
        "estatus_atencion": "CANCELADO",
        "plazo_tipo": "SIN_PLAZO",
        "plazo_dias_habiles": None,
    }
    if body.accion == "CC":
        changes.update(naturaleza="CC", estatus_atencion="CONOCIMIENTO")
    mutate(db, record, body.version, changes, user.username, "CIERRE_SEGUIMIENTO", today)
    db.commit()
    return serialize(record, today)


class AreaPatch(InputModel):
    correo_principal: Email | None = None
    correos_cc: str | None = Field(None, max_length=500)
    titular_nombre: str = Field(default="", max_length=250)
    analistas_sugeridos_json: list[str] = Field(default_factory=list, max_length=100)


@router.get("/areas")
def areas(user=Depends(current_user), db=Depends(get_db)):
    return [snapshot(area) for area in db.scalars(select(Area).order_by(Area.id))]


@router.patch("/areas/{clave}")
def edit_area(clave: AreaKey, body: AreaPatch, user=Depends(current_user), db=Depends(get_db)):
    require_dispatcher(user)
    area = db.scalar(select(Area).where(Area.clave == clave))
    if not area:
        raise HTTPException(404, "Área no encontrada.")
    before = snapshot(area)
    values = body.model_dump(exclude_unset=True)
    if "correos_cc" in values:
        try:
            values["correos_cc"] = ";".join(outlook.split_cc(values["correos_cc"])) or None
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
    for key, value in values.items():
        setattr(area, key, value)
    db.flush()
    log(db, user.username, area, "EDICION", before=before)
    db.commit()
    return snapshot(area)


def attachment(content, mime, name):
    return Response(
        content, media_type=mime, headers={"Content-Disposition": f'attachment; filename="{name}"'}
    )


def register_notice(db, user, record, now, today):
    if user.role != "Auditor":
        mutate(
            db,
            record,
            record.version,
            {"ultimo_recordatorio_at": now, "recordatorios_count": record.recordatorios_count + 1},
            user.username,
            "BORRADOR_OUTLOOK",
            today,
        )


@router.post("/oficios/{record_id}/outlook-turno-eml")
def turn_draft(record_id: int, request: Request, user=Depends(current_user), db=Depends(get_db)):
    record = get_record(db, record_id, user)
    config = request.app.state.settings
    today = config.today()
    state = semaphore(record, today, load_calendar(db))
    to, cc = outlook.recipients(db, [record.area_asignada])
    subject = f"[SICOA · {record.folio_ssg}] Turno de oficio {record.numero_oficio}"
    if state["codigo"] in {"AMBAR_CRITICO_48H", "ROJO_VENCIDO"}:
        subject += " · URGENTE"
    lines = [
        f"Turno a {record.area_asignada} · {record.folio_ssg}",
        f"Oficio {record.numero_oficio}",
        f"Firmante: {record.firmante_nombre}",
        f"Dirigido a: {record.dirigido_nombre}",
        record.asunto,
        f"Fecha límite: {record.fecha_limite_respuesta or 'Sin plazo'}",
        f"Estatus: {state['etiqueta']}",
    ]
    data = outlook.draft(to, cc, subject, lines, outlook.entry_attachment(record, config.data_dir))
    register_notice(db, user, record, utcnow(), today)
    db.commit()
    return attachment(data, "message/rfc822", f"Turno-{record.folio_ssg}.eml")


@router.get("/oficios/{record_id}/calendario-ics")
def event(record_id: int, request: Request, user=Depends(current_user), db=Depends(get_db)):
    record = get_record(db, record_id, user)
    day = record.fecha_limite_respuesta
    if not day:
        if not record.fecha_recepcion:
            raise HTTPException(422, "Capture la fecha de recepción o de vencimiento para agendar.")
        day = add_business_days(record.fecha_recepcion, 1, load_calendar(db).holidays)
    to, _ = outlook.recipients(db, [record.area_asignada])
    return attachment(
        outlook.calendar_event(record, day, to),
        "text/calendar; charset=utf-8",
        f"Vencimiento-{record.folio_ssg}.ics",
    )


@router.post("/alertas/outlook-recordatorio-eml")
@router.post("/alertas/recordatorio-express")
def reminder(body: Reminder, request: Request, user=Depends(current_user), db=Depends(get_db)):
    if user.role == "Responsable_Area" and body.area and body.area != user.area:
        raise HTTPException(403, "El área solicitada queda fuera de su alcance.")
    today = request.app.state.settings.today()
    calendar = load_calendar(db)
    query = scoped_query(user)
    if body.oficio_ids is not None:
        ids = set(body.oficio_ids)
        query = query.where(Oficio.id.in_(ids))
        if set(db.scalars(query.with_only_columns(Oficio.id))) != ids:
            raise HTTPException(403, "La selección contiene expedientes fuera de su alcance.")
    if body.area:
        query = query.where(Oficio.area_asignada == body.area)
    query = query.where(
        Oficio.requiere_respuesta.is_(True),
        Oficio.estatus_atencion.not_in(["ATENDIDO", "CANCELADO"]),
        Oficio.fecha_limite_respuesta.is_not(None),
    ).order_by(Oficio.id)
    selected = []
    now = utcnow()
    for record in db.scalars(query):
        state = semaphore(record, today, calendar)
        if state["codigo"] not in {"ROJO_VENCIDO", "AMBAR_CRITICO_48H"} or snoozed(record, today):
            continue
        if body.responsable and fold(body.responsable) not in fold(record.responsables_detalle):
            continue
        label = state["etiqueta"] + f" · {abs(state['dias_habiles'])} días hábiles"
        selected.append((priority_key(record, state["codigo"]), record, label))
        register_notice(db, user, record, now, today)
    selected.sort(key=lambda row: row[0])
    lines = [
        f"Seguimiento de correspondencia · {today:%d/%m/%Y}",
        body.area or (user.area if user.role == "Responsable_Area" else "Todas las áreas"),
    ]
    for _, record, label in selected:
        subject = " ".join(record.asunto.split())
        if len(subject) > 120:
            subject = subject[:117].rstrip() + "…"
        lines.append(
            f"• {record.folio_ssg} · {record.numero_oficio} · {record.area_asignada} · {label} · {RISK_LABEL[record.nivel_riesgo]} · Límite {record.fecha_limite_respuesta:%d/%m/%Y} — {subject}"
        )
    if not selected:
        lines.append(
            "Sin oficios vencidos o con vencimiento en los próximos dos días hábiles para esta selección."
        )
    scope = body.area or (user.area if user.role == "Responsable_Area" else None)
    to, cc = outlook.recipients(db, [scope] if scope else [r.area_asignada for _, r, _ in selected])
    subject = f"[SICOA · {scope or 'Todas las áreas'}] Recordatorio de oficios por vencer ({today:%d/%m/%Y})"
    body_text = "\n".join(lines)
    if request.url.path.endswith("-eml"):
        data = outlook.draft(to, cc, subject, lines)
        db.commit()
        return attachment(data, "message/rfc822", f"Recordatorio-{scope or 'SSG'}.eml")
    db.commit()
    return {
        "to": to,
        "cc": cc,
        "subject": subject,
        "body_text": body_text,
        "mailto_url": outlook.quick_link(to, cc, subject, body_text),
        "texto": "\n".join(lines),
        "incluidos": len(selected),
        "oficio_ids": [r.id for _, r, _ in selected],
        "registrado": bool(selected) and user.role != "Auditor",
    }
