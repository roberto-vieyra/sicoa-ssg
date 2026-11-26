from datetime import date

from backend.app.services.calendar_service import BusinessCalendar, business_days_between
from backend.app.services.calendar_service import add_business_days as add_business_days

PLAZOS = {
    "HORAS_24": 1,
    "DIAS_HABILES_2": 2,
    "DIAS_HABILES_3": 3,
    "DIAS_HABILES_5": 5,
    "DIAS_HABILES_10": 10,
}
PRIORITY = {
    "ROJO_VENCIDO": 0,
    "SIN_PLAZO_CRITICO": 1,
    "AMBAR_CRITICO_48H": 2,
    "REZAGO_SIN_PLAZO": 3,
    "VERDE_EN_TIEMPO": 4,
    "PENDIENTE_SIN_PLAZO": 5,
    "AZUL_ATENDIDO": 6,
    "GRIS_INFORMATIVO": 7,
}


def semaphore(record, reference: date, calendar=BusinessCalendar()):
    get = record.get if isinstance(record, dict) else lambda key: getattr(record, key, None)

    def result(code, label, days=None, age=None):
        return {
            "codigo": code,
            "etiqueta": label,
            "dias_habiles": days,
            "dias_atraso_habiles": -days if code == "ROJO_VENCIDO" else None,
            "dias_restantes_habiles": days if days is not None and code != "ROJO_VENCIDO" else None,
            "dias_habiles_desde_recepcion": age,
        }

    state = get("estatus_atencion")
    if state == "CANCELADO":
        return result("GRIS_INFORMATIVO", "CANCELADO")
    if state == "ATENDIDO":
        return result("AZUL_ATENDIDO", "ATENDIDO")
    if not get("requiere_respuesta"):
        return result(
            "GRIS_INFORMATIVO", "INFORMATIVO / CC" if get("naturaleza") == "CC" else "INFORMATIVO"
        )
    deadline = get("fecha_limite_respuesta")
    if isinstance(deadline, str):
        deadline = date.fromisoformat(deadline)
    if deadline:
        days = business_days_between(reference, deadline, calendar.holidays)
        if deadline < reference:
            return result("ROJO_VENCIDO", "VENCIDO", days)
        if days <= 2:
            return result("AMBAR_CRITICO_48H", "CRÍTICO ≤48H", days)
        return result("VERDE_EN_TIEMPO", "EN TIEMPO", days)
    received = get("fecha_recepcion")
    if isinstance(received, str):
        received = date.fromisoformat(received)
    age = business_days_between(received, reference, calendar.holidays) if received else None
    if get("nivel_riesgo") == "CRITICO":
        return result("SIN_PLAZO_CRITICO", "DEFINIR PLAZO CRÍTICO", age=age)
    if age is not None and age >= calendar.backlog_days:
        return result("REZAGO_SIN_PLAZO", "REZAGO SIN PLAZO", age=age)
    return result("PENDIENTE_SIN_PLAZO", "PENDIENTE DE PLAZO", age=age)
