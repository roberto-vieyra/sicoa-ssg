from datetime import date
from email import message_from_bytes, policy
from urllib.parse import parse_qs, urlsplit

from sqlalchemy import select

from backend.app.db.migrations import migrate
from backend.app.db.models import Counter, Oficio
from backend.app.services.outlook_service import quick_link
from backend.tests.conftest import token
from backend.tests.test_api import create, tiny_pdf


def test_migrate_real_import_preserves_every_field(real_client):
    engine = real_client.app.state.engine

    def snapshot():
        with engine.connect() as conn:
            return conn.execute(select(Oficio.__table__).order_by(Oficio.id)).all(), conn.scalar(
                select(Counter.value).where(Counter.key == "folio")
            )

    original = snapshot()
    assert len(original[0]) == original[1] == 962
    assert migrate(engine) == []
    assert snapshot() == original
    assert (
        real_client.get("/api/oficios/next-folio", headers=token(real_client)).json()["folio_ssg"]
        == "SSG963"
    )


def test_outlook_and_contacts(client, auth, payload, monkeypatch):
    monkeypatch.setattr(client.app.state.settings, "today", lambda: date(2026, 11, 10))
    gai = token(client, "gai", "GerenciaGAI2026!")
    gsa = token(client, "gsa", "GerenciaGSA2026!")
    auditor = token(client, "auditor", "Auditor2026!")
    fields = {
        "correo_principal": "mesa@example.org",
        "correos_cc": "copia@example.org; MESA@example.org",
        "analistas_sugeridos_json": ["Mario"],
    }
    areas = "/api/areas"
    assert client.patch(areas + "/GAI", headers=auth, json=fields).status_code == 200
    assert (
        client.patch(
            areas + "/SSG", headers=auth, json={"correo_principal": "ssg@example.org"}
        ).status_code
        == 200
    )
    assert client.patch(areas + "/GAI", headers=gai, json=fields).status_code == 403
    assert (
        client.patch(
            areas + "/GAI", headers=auth, json={"correo_principal": "a@b.mx\r\nBcc: x@y.mx"}
        ).status_code
        == 422
    )
    assert (
        next(a for a in client.get(areas, headers=gai).json() if a["clave"] == "GAI")[
            "correo_principal"
        ]
        == "mesa@example.org"
    )
    contact = client.post(
        "/api/funcionarios",
        headers=auth,
        json={"nombre_mostrar": "Prueba local", "correo_electronico": "persona@example.org"},
    ).json()
    result = client.patch(
        "/api/funcionarios/" + str(contact["id"]),
        headers=auth,
        json={"version": contact["version"], "correo_electronico": None},
    )
    assert result.status_code == 200 and result.json()["correo_electronico"] is None
    rec = create(client, auth, {**payload, "asunto": "Árbol <oficio> " * 80})
    path = "/api/oficios/" + str(rec["id"])
    pdf = tiny_pdf()
    assert (
        client.post(
            path + "/documento",
            headers=auth,
            files={"file": ("entrada.pdf", pdf)},
            data={"version": 1},
        ).status_code
        == 200
    )
    for endpoint, method in [("/outlook-turno-eml", "post"), ("/calendario-ics", "get")]:
        assert getattr(client, method)(path + endpoint, headers=gsa).status_code == 403

    def parse(response):
        assert response.status_code == 200, response.text[:80]
        assert response.headers["content-type"] == "message/rfc822"
        msg = message_from_bytes(response.content, policy=policy.default)
        assert msg["X-Unsent"] == "1" and not msg.defects
        assert (
            str(msg["To"]) == "mesa@example.org"
            and str(msg["Cc"]) == "copia@example.org, ssg@example.org"
        )
        return msg

    turn = client.post(path + "/outlook-turno-eml", headers=auditor)
    msg = parse(turn)
    assert turn.headers["content-disposition"] == 'attachment; filename="Turno-SSG001.eml"'
    assert "URGENTE" in str(msg["Subject"])
    assert "&lt;oficio&gt;" in msg.get_body(("html",)).get_content()
    attached = list(msg.iter_attachments())
    assert (
        len(attached) == 1
        and attached[0].get_filename() == "entrada.pdf"
        and attached[0].get_payload(decode=True) == pdf
    )
    assert client.get(path, headers=auth).json()["version"] == 2
    parse(client.post(path + "/outlook-turno-eml", headers=gai))
    selection = {"area": "GAI", "oficio_ids": [rec["id"]]}
    reminder = parse(
        client.post("/api/alertas/outlook-recordatorio-eml", headers=gai, json=selection)
    )
    assert rec["folio_ssg"] in reminder.get_body(("html",)).get_content()
    express = client.post(
        "/api/alertas/recordatorio-express", headers=auditor, json=selection
    ).json()
    assert express["to"] == ["mesa@example.org"] and express["mailto_url"].startswith("mailto:")
    updated = client.get(path, headers=auth).json()
    assert (
        updated["recordatorios_count"] == 2
        and updated["version"] == 4
        and updated["ultimo_recordatorio_at"]
    )
    assert (
        client.patch(path, headers=auth, json={"version": 2, "asunto": "Otro"}).status_code == 409
    )
    event = client.get(path + "/calendario-ics", headers=gai)
    assert event.headers["content-disposition"] == 'attachment; filename="Vencimiento-SSG001.ics"'
    lines = event.content.split(b"\r\n")
    assert max(map(len, lines)) <= 75 and lines[-1] == b""
    for required in (
        b"BEGIN:VCALENDAR",
        b"BEGIN:VEVENT",
        b"BEGIN:VALARM",
        b"TRIGGER:-P1D",
        b"ATTENDEE:mailto:mesa@example.org",
    ):
        assert required in lines
    assert b"DTSTART;TZID=America/Mexico_City:20261111T090000" in lines


def test_mailto_utf8_budget():
    body = "Seguimiento & revisión\n" * 300
    url = quick_link(["a@example.org"], [], "Corte", body)
    assert len(url) <= 1800 and "�" not in parse_qs(urlsplit(url).query)["body"][0]
    assert body.replace("\n", "\r\n").startswith(parse_qs(urlsplit(url).query)["body"][0])


def test_recent_backlog_and_copy(client, auth, payload, monkeypatch):
    monkeypatch.setattr(client.app.state.settings, "today", lambda: date(2026, 11, 10))

    def add(**kw):
        return create(client, auth, {**payload, "plazo_tipo": "SIN_PLAZO", **kw})

    cc = add(naturaleza="CC", requiere_respuesta=False, riesgo_manual=True, nivel_riesgo="CRITICO")
    assert cc["nivel_riesgo_efectivo"] == "ESTANDAR"
    old = add(fecha_recepcion="2026-01-04")
    recent = add()
    add(fecha_recepcion="2026-11-20")
    data = client.get("/api/alertas/resumen", headers=auth).json()
    assert [
        data[k]
        for k in (
            "vencidos",
            "proximos_48h",
            "contador_por_vencer",
            "sin_plazo_recientes",
            "rezago_historico",
        )
    ] == [0, 0, 0, 1, 1]
    assert data["grupos"]["sin_plazo_recientes"][0]["id"] == recent["id"]
    path = f"/api/oficios/{old['id']}/sin-seguimiento"
    body = {"version": 1, "accion": "ARCHIVAR"}
    archived = client.post(path, headers=auth, json=body)
    assert archived.status_code == 200 and archived.json()["estatus_atencion"] == "CANCELADO"
    assert client.post(path, headers=auth, json=body).status_code == 409
