import re
import unicodedata
from collections.abc import Mapping

FIELDS = ("numero_oficio", "firmante_nombre", "firmante_cargo", "asunto")
CRITICAL = re.compile(
    r"\b(?:SABG\s*[/\-]\s*OIC\b|(?:OIC|UJ|DCI)\s*[/\-]|CONTRALORIA\b|"
    r"ORGANO INTERNO DE CONTROL\b|SHCP\b|SECRETARIA DE HACIENDA\b|DIRECTOR GENERAL\b)"
)
HIGH = re.compile(
    r"\b(?:AUDITORIA|URGENTE|24\s*(?:HRS?|HORAS?)|REQUERIMIENTO|SEGUROS|LITIGIO|INSUS|SEDENA)\b"
)


def fold(value):
    return " ".join(
        "".join(
            c
            for c in unicodedata.normalize("NFD", str(value or "").upper())
            if not unicodedata.combining(c)
        ).split()
    )


def classify_risk(record=None, **fields):
    def value(key):
        return fields.get(
            key, record.get(key) if isinstance(record, Mapping) else getattr(record, key, "")
        )

    text = " | ".join(fold(value(key)) for key in FIELDS)
    if CRITICAL.search(text):
        return "CRITICO"
    return "ALTO" if HIGH.search(text) else "ESTANDAR"
