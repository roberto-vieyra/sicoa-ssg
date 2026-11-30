from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy import select

from backend.app.db.models import DiaInhabil, SystemSetting


@dataclass(frozen=True)
class BusinessCalendar:
    holidays: frozenset[date] = frozenset()
    backlog_days: int = 10
    recent_days: int = 15


def load_calendar(db):
    if "business_calendar" not in db.info:
        holidays = db.scalars(select(DiaInhabil.fecha).where(DiaInhabil.activo.is_(True)))
        setting = db.get(SystemSetting, "dias_rezago_sin_plazo")
        recent = db.get(SystemSetting, "dias_ventana_sin_plazo_reciente")
        db.info["business_calendar"] = BusinessCalendar(
            frozenset(holidays),
            int(setting.value) if setting else 10,
            int(recent.value) if recent else 15,
        )
    return db.info["business_calendar"]


def federal_days(year):
    def monday(month, nth):
        first = date(year, month, 1)
        return first + timedelta(days=(-first.weekday()) % 7 + 7 * (nth - 1))

    return {
        date(year, 1, 1): "Año Nuevo",
        monday(2, 1): "Día de la Constitución",
        monday(3, 3): "Natalicio de Benito Juárez",
        date(year, 5, 1): "Día del Trabajo",
        date(year, 9, 16): "Día de la Independencia",
        monday(11, 3): "Revolución Mexicana",
        date(year, 12, 25): "Navidad",
    }


def add_business_days(start, days, holidays=frozenset()):
    if days < 0:
        raise ValueError("Los días de plazo no pueden ser negativos.")
    while days:
        start += timedelta(days=1)
        if start.weekday() < 5 and start not in holidays:
            days -= 1
    return start


def business_days_between(start, end, holidays=frozenset()):
    if end < start:
        return -business_days_between(end, start, holidays)
    weeks, remainder = divmod((end - start).days, 7)
    weekdays = weeks * 5 + sum(
        (start.weekday() + offset) % 7 < 5 for offset in range(1, remainder + 1)
    )
    return weekdays - sum(start < day <= end and day.weekday() < 5 for day in holidays)
