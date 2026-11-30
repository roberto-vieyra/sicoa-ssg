from datetime import date

from sqlalchemy import String, cast, select

from backend.app.db.models import AuditLog, Oficio
from backend.app.services.calendar import PRIORITY, semaphore
from backend.app.services.risk import fold

CATEGORIES = {
    "ROJO_VENCIDO": "vencidos",
    "AMBAR_CRITICO_48H": "criticos_48h",
    "SIN_PLAZO_CRITICO": "sin_plazo_critico",
    "REZAGO_SIN_PLAZO": "rezago_silencioso",
    "PENDIENTE_SIN_PLAZO": "pendientes_sin_plazo",
    "AZUL_ATENDIDO": "atendidos",
    "GRIS_INFORMATIVO": "informativos",
    "VERDE_EN_TIEMPO": "en_tiempo",
}
URGENT = {"ROJO_VENCIDO", "SIN_PLAZO_CRITICO", "AMBAR_CRITICO_48H"}
AREAS = ("SSG", "GAI", "GSA", "DRM", "SA")
RISK_LABEL = {"CRITICO": "CRÍTICO", "ALTO": "ALTO", "ESTANDAR": "ESTÁNDAR"}
SEARCH_FIELDS = (
    "folio_ssg",
    "numero_oficio",
    "asunto",
    "firmante_nombre",
    "dirigido_nombre",
    "responsables_detalle",
    "observaciones_fisicas",
)


def document_flags(record):
    entry = (record.documento_entrada_ruta or "").startswith("uploads/")
    receipt = (record.acuse_respuesta_ruta or "").startswith("uploads/")
    return {
        "documento_entrada_disponible": entry,
        "acuse_respuesta_disponible": receipt,
        "falta_pdf_entrada": record.naturaleza == "ORIGINAL"
        and record.estatus_atencion not in {"ATENDIDO", "CANCELADO"}
        and not entry,
        "falta_acuse_respuesta": record.estatus_atencion == "ATENDIDO" and not receipt,
    }


def snoozed(record, today):
    return bool(record.alerta_pospuesta_hasta and today < record.alerta_pospuesta_hasta)


def priority_key(record, code):
    return (
        PRIORITY[code],
        record.fecha_limite_respuesta or date.max,
        {"CRITICO": 0, "ALTO": 1, "ESTANDAR": 2}[record.nivel_riesgo],
        record.fecha_recepcion or date.max,
        record.id,
    )


def latest_turn(db, user):
    query = (
        select(AuditLog, Oficio)
        .join(Oficio, AuditLog.entity_id == cast(Oficio.id, String))
        .where(
            AuditLog.entity_type == "oficios",
            AuditLog.action.in_(["TURNO", "CREACION"]),
            Oficio.estatus_atencion.not_in(["ATENDIDO", "CANCELADO"]),
            Oficio.requiere_respuesta.is_(True),
            (Oficio.nivel_riesgo == "CRITICO") | (Oficio.plazo_tipo == "HORAS_24"),
        )
    )
    if user.area:
        query = query.where(Oficio.area_asignada == user.area)
    for event, record in db.execute(query.order_by(AuditLog.id.desc())):
        after = event.after_json or {}
        if after.get("area_asignada") == record.area_asignada and (
            after.get("nivel_riesgo") == "CRITICO" or after.get("plazo_tipo") == "HORAS_24"
        ):
            return {
                "evento_id": event.id,
                "id": record.id,
                "folio_ssg": record.folio_ssg,
                "numero_oficio": record.numero_oficio,
                "area": record.area_asignada,
                "timestamp": event.created_at,
            }
    return None


def card(record, state, flags):
    fields = (
        "id",
        "folio_ssg",
        "numero_oficio",
        "area_asignada",
        "responsables_detalle",
        "nivel_riesgo",
        "version",
        "fecha_recepcion",
        "fecha_limite_respuesta",
        "ultimo_recordatorio_at",
        "recordatorios_count",
        "alerta_pospuesta_hasta",
    )
    return {
        **{key: getattr(record, key) for key in fields},
        "asunto": record.asunto[:200],
        "semaforo": state,
        **flags,
    }


def summarize(records, reference, calendar, areas, detail=True):
    keys = [
        "total",
        *CATEGORIES.values(),
        "brecha_documental_entrada",
        "brecha_documental_acuse",
        "total_urgentes_campana",
        "proximos_48h",
        "sin_plazo_recientes",
        "rezago_historico",
        "contador_por_vencer",
    ]
    totals = dict.fromkeys(keys, 0)
    groups = {area: dict.fromkeys(keys, 0) for area in areas}
    alerts, gaps = [], []
    sections = {
        name: [] for name in ("vencidos", "proximos_48h", "sin_plazo_recientes", "rezago_historico")
    }
    for record in records:
        state = semaphore(record, reference, calendar)
        code = state["codigo"]
        flags = document_flags(record)
        active = not snoozed(record, reference)
        section = {"ROJO_VENCIDO": "vencidos", "AMBAR_CRITICO_48H": "proximos_48h"}.get(code)
        if (
            record.naturaleza == "ORIGINAL"
            and record.requiere_respuesta
            and record.estatus_atencion not in {"ATENDIDO", "CANCELADO"}
            and not record.fecha_limite_respuesta
            and (record.fecha_recepcion is None or record.fecha_recepcion <= reference)
        ):
            age = state["dias_habiles_desde_recepcion"]
            section = (
                "sin_plazo_recientes"
                if age is not None and 0 <= age <= calendar.recent_days
                else "rezago_historico"
            )
        dated = section in {"vencidos", "proximos_48h"}
        if section and active and detail:
            sections[section].append(card(record, state, flags))
        for counts in (totals, groups[record.area_asignada]):
            counts["total"] += 1
            counts[CATEGORIES[code]] += 1
            counts["brecha_documental_entrada"] += flags["falta_pdf_entrada"]
            counts["brecha_documental_acuse"] += flags["falta_acuse_respuesta"]
            counts["total_urgentes_campana"] += dated and active
            counts["contador_por_vencer"] += dated and active
            if section and section != "vencidos":
                counts[section] += 1
        if detail:
            if active and (code in URGENT or code == "REZAGO_SIN_PLAZO"):
                alerts.append((priority_key(record, code), card(record, state, flags)))
            if flags["falta_pdf_entrada"] or flags["falta_acuse_respuesta"]:
                gaps.append(card(record, state, flags))
    return {
        **totals,
        "grupos": {
            key: sorted(
                rows,
                key=lambda r: (
                    r["fecha_limite_respuesta"] or date.max,
                    {"CRITICO": 0, "ALTO": 1, "ESTANDAR": 2}[r["nivel_riesgo"]],
                    r["id"],
                ),
            )
            for key, rows in sections.items()
        },
        "agrupado_por_area": groups,
        "alertas_activas": [v for _, v in sorted(alerts)],
        "brechas": gaps,
    }


def list_records(db, query, *, reference, calendar, q, semaforo, doc_status, sort_by, start, size):
    search = fold(q)
    results = []
    for record in db.scalars(query):
        if search and not any(search in fold(getattr(record, key)) for key in SEARCH_FIELDS):
            continue
        flags = document_flags(record)
        if doc_status != "todos":
            flag = (
                "documento_entrada_disponible"
                if doc_status.endswith("entrada")
                else "acuse_respuesta_disponible"
            )
            if flags[flag] != doc_status.startswith("con_"):
                continue
        state = semaphore(record, reference, calendar)
        code = state["codigo"]
        if semaforo == "urgentes":
            if code not in {"ROJO_VENCIDO", "AMBAR_CRITICO_48H"} or snoozed(record, reference):
                continue
        elif semaforo and semaforo not in {code, CATEGORIES[code], "todos"}:
            continue
        if sort_by == "urgencia_asc":
            order = priority_key(record, code)
        elif sort_by == "recepcion_desc":
            order = (-(record.fecha_recepcion or date.min).toordinal(), -record.id)
        else:
            order = (-record.anio, -record.consecutivo_anual, -record.id)
        results.append((order, record))
    results.sort(key=lambda row: row[0])
    return [r for _, r in results[start : start + size]], len(results)
