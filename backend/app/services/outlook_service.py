"""Archivos de intercambio para Outlook. No requiere un cliente ni una cuenta."""

import re
from datetime import UTC, datetime
from email.errors import HeaderParseError
from email.headerregistry import Address
from email.message import EmailMessage
from email.policy import SMTP
from email.utils import format_datetime, make_msgid
from html import escape
from pathlib import Path
from urllib.parse import quote

from sqlalchemy import select

from backend.app.db.models import Area


def mailbox(value):
    if not value:
        return None
    if any(ord(char) < 32 for char in value):
        raise ValueError("El correo contiene caracteres de control.")
    try:
        addr = Address(addr_spec=value.strip())
        if not addr.username or not addr.domain or not addr.addr_spec.isascii():
            raise ValueError
    except (ValueError, IndexError, HeaderParseError) as exc:
        raise ValueError("Indique un correo electrónico válido.") from exc
    return addr.addr_spec


def split_cc(value):
    return [mailbox(item.strip()) for item in re.split("[;,]", value or "") if item.strip()]


def recipients(db, keys):
    areas = {area.clave: area for area in db.scalars(select(Area))}
    selected = [areas[key] for key in sorted(set(keys)) if key in areas]
    to = [area.correo_principal for area in selected]
    cc = [addr for area in selected for addr in split_cc(area.correos_cc)]
    if selected and "SSG" in areas:
        cc.append(areas["SSG"].correo_principal)
    seen = set()

    def unique(values):
        result = []
        for value in values:
            if value and value.casefold() not in seen:
                seen.add(value.casefold())
                result.append(value)
        return result

    return unique(to), unique(cc)


def quick_link(to, cc, subject, body):
    base = "mailto:" + quote(",".join(to), safe="@,") + "?cc=" + quote(",".join(cc), safe="@,")
    suffix = "&subject=" + quote(subject, safe="") + "&body="
    if len(base) + len(suffix) > 1800:
        return "mailto:"
    base += suffix
    body = body.replace("\r\n", "\n").replace("\n", "\r\n")
    lo, hi = 0, len(body)
    while lo < hi:
        mid = (lo + hi + 1) // 2
        if len(base) + len(quote(body[:mid], safe="")) <= 1800:
            lo = mid
        else:
            hi = mid - 1
    return base + quote(body[:lo], safe="")


def draft(to, cc, subject, lines, attachment=None):
    msg = EmailMessage(policy=SMTP)
    msg["X-Unsent"] = "1"
    msg["Date"] = format_datetime(datetime.now(UTC))
    msg["Message-ID"] = make_msgid(domain="sicoa.local")
    msg["To"] = ", ".join(to)
    if cc:
        msg["Cc"] = ", ".join(cc)
    msg["Subject"] = " ".join(subject.splitlines())
    msg.set_content("\n\n".join(lines))
    msg.add_alternative(
        "<html><body>"
        + "".join("<p>" + escape(line).replace("\n", "<br>") + "</p>" for line in lines)
        + "</body></html>",
        subtype="html",
    )
    if attachment:
        name, data = attachment
        msg.add_attachment(data, maintype="application", subtype="pdf", filename=name)
    return msg.as_bytes()


def entry_attachment(record, root):
    relative = record.documento_entrada_ruta or ""
    if not record.tiene_documento_entrada or not relative.startswith("uploads/"):
        return None
    path = (root / relative).resolve()
    if path.is_relative_to((root / "uploads").resolve()) and path.is_file():
        name = Path(record.documento_entrada_nombre or "Oficio.pdf").name
        return " ".join(name.splitlines()), path.read_bytes()
    return None


def calendar_event(record, day, to):
    def clean(value):
        return (
            value.replace("\\", "\\\\")
            .replace("\r\n", "\n")
            .replace("\r", "\n")
            .replace("\n", "\\n")
            .replace(";", "\\;")
            .replace(",", "\\,")
        )

    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//SICOA-SSG//ES",
        "CALSCALE:GREGORIAN",
        "BEGIN:VTIMEZONE",
        "TZID:America/Mexico_City",
        "BEGIN:STANDARD",
        "DTSTART:20221030T020000",
        "TZOFFSETFROM:-0500",
        "TZOFFSETTO:-0600",
        "TZNAME:CST",
        "END:STANDARD",
        "END:VTIMEZONE",
        "BEGIN:VEVENT",
        f"UID:oficio-{record.id}-{record.folio_ssg}@sicoa.local",
        datetime.now(UTC).strftime("DTSTAMP:%Y%m%dT%H%M%SZ"),
        day.strftime("DTSTART;TZID=America/Mexico_City:%Y%m%dT090000"),
        "SUMMARY:" + clean(f"Vence {record.folio_ssg} · {record.numero_oficio}"),
        "DESCRIPTION:" + clean(record.asunto + "\nFirmante: " + record.firmante_nombre),
        *["ATTENDEE:mailto:" + addr for addr in to],
        "BEGIN:VALARM",
        "TRIGGER:-P1D",
        "ACTION:DISPLAY",
        "DESCRIPTION:Vencimiento de oficio",
        "END:VALARM",
        "END:VEVENT",
        "END:VCALENDAR",
    ]
    folded = []
    for line in lines:
        part = bytearray()
        for char in line:
            data = char.encode()
            if len(part) + len(data) > 75:
                folded.append(bytes(part))
                part = bytearray(b" ")
            part.extend(data)
        folded.append(bytes(part))
    return b"\r\n".join(folded) + b"\r\n"
