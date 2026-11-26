import json
from datetime import date
from io import BytesIO

import pytest
from pypdf import PdfReader
from sqlalchemy import delete, select, update

from backend.app.core.config import Settings
from backend.app.db.migrations import migrate
from backend.app.db.models import Oficio, SystemSetting
from backend.app.services.risk import classify_risk, fold
from backend.tests.conftest import token
from backend.tests.test_api import create, tiny_pdf


@pytest.fixture
def clock(monkeypatch):
    reference = [date(2026, 11, 13)]
    monkeypatch.setattr(Settings, "today", lambda self: reference[0])
    return reference


def test_calendar_assignment_manual_override_and_mutations(client, auth, payload, clock):
    gai = token(client, "gai", "GerenciaGAI2026!")
    auditor = token(client, "auditor", "Auditor2026!")
    gsa = token(client, "gsa", "GerenciaGSA2026!")
    calendar = "/api/config/dias-inhabiles"
    holidays = client.get(calendar, headers=auditor).json()
    assert {d["fecha"] for d in holidays} == {
        "2026-01-01",
        "2026-02-02",
        "2026-03-16",
        "2026-05-01",
        "2026-09-16",
        "2026-11-16",
        "2026-12-25",
        "2027-01-01",
        "2027-02-01",
        "2027-03-15",
        "2027-05-01",
        "2027-09-16",
        "2027-11-15",
        "2027-12-25",
    }
    custom = {"fecha": "2026-11-17", "descripcion": "Cierre de oficina"}
    assert client.get(calendar).status_code == 401
    for headers in (gai, auditor):
        assert client.post(calendar, headers=headers, json=custom).status_code == 403
        assert (
            client.patch(calendar + "/1", headers=headers, json={"activo": False}).status_code
            == 403
        )
        assert client.delete(calendar + "/1", headers=headers).status_code == 403
        assert client.get("/api/config/alertas", headers=headers).status_code == 403
    result = client.post(calendar, headers=auth, json=custom)
    assert result.status_code == 201, result.text
    url = calendar + "/" + str(result.json()["id"])
    assert client.post(calendar, headers=auth, json=custom).status_code == 409
    assert client.patch(url, headers=auth, json={"activo": False}).json()["activo"] is False
    row = create(
        client,
        auth,
        {
            **payload,
            "numero_oficio": "UJ/DJACC/17",
            "fecha_recepcion": "2026-11-13",
            "plazo_tipo": "HORAS_24",
        },
    )
    assert (row["nivel_riesgo"], row["fecha_limite_respuesta"]) == ("CRITICO", "2026-11-17")
    assert client.delete(url, headers=auth).status_code == 204
    assert (
        client.patch("/api/config/alertas", headers=auth, json={"dias_rezago_sin_plazo": 4}).json()[
            "dias_rezago_sin_plazo"
        ]
        == 4
    )
    seeded = next(h for h in holidays if h["fecha"] == "2026-12-25")
    assert client.delete(calendar + "/" + str(seeded["id"]), headers=auth).status_code == 204
    migrate(client.app.state.engine)
    assert len(client.get(calendar, headers=auth).json()) == 13
    assert client.get("/api/config/alertas", headers=auth).json()["dias_rezago_sin_plazo"] == 4

    row = create(
        client,
        auth,
        {**payload, "plazo_tipo": "SIN_PLAZO", "firmante_cargo": "Órgano Interno de Control"},
    )
    path = f"/api/oficios/{row['id']}"
    term = {"version": row["version"], "plazo_tipo": "HORAS_24"}
    for denied in (gsa, auditor):
        assert client.post(path + "/asignar-plazo", headers=denied, json=term).status_code == 403
    assigned = client.post(path + "/asignar-plazo", headers=gai, json=term).json()
    assert assigned["fecha_limite_respuesta"] == "2026-11-17"
    assert assigned["plazo_tipo"] == "HORAS_24"
    assert client.post(path + "/asignar-plazo", headers=gai, json=term).status_code == 409
    changed = client.patch(
        path,
        headers=auth,
        json={
            "version": assigned["version"],
            "plazo_tipo": "HORAS_24",
            "fecha_recepcion": row["fecha_recepcion"],
            "firmante_cargo": "Auditoría",
        },
    ).json()
    assert (changed["nivel_riesgo"], changed["fecha_limite_respuesta"]) == ("ALTO", "2026-11-17")
    manual = client.patch(
        path,
        headers=auth,
        json={"version": changed["version"], "riesgo_manual": True, "nivel_riesgo": "ESTANDAR"},
    ).json()
    held = client.patch(
        path, headers=auth, json={"version": manual["version"], "numero_oficio": "DCI/88"}
    ).json()
    assert held["nivel_riesgo"] == "ESTANDAR" and held["riesgo_manual"]
    automatic = client.patch(
        path, headers=auth, json={"version": held["version"], "riesgo_manual": False}
    ).json()
    assert automatic["nivel_riesgo"] == "CRITICO"


def test_guard_layers_snooze_reminder_scope_and_audit(client, auth, payload, clock):
    gai = token(client, "gai", "GerenciaGAI2026!")
    gsa = token(client, "gsa", "GerenciaGSA2026!")
    auditor = token(client, "auditor", "Auditor2026!")
    desk = token(client, "oficialia", "Oficialia2026!")

    def add(**fields):
        return create(
            client,
            auth,
            {**payload, "plazo_tipo": "SIN_PLAZO", "responsables_detalle": "MARÍO", **fields},
        )

    overdue = add(plazo_tipo="FECHA_FIJA", fecha_limite_respuesta="2026-11-12")
    critical = add(numero_oficio="SABG/OIC/1")
    soon = add(plazo_tipo="FECHA_FIJA", fecha_limite_respuesta="2026-11-18")
    backlog = add(fecha_recepcion="2026-10-01", asunto="Auditoría")
    recent = add(fecha_recepcion="2026-11-12")
    future = add(plazo_tipo="FECHA_FIJA", fecha_limite_respuesta="2026-11-19")
    closed = add(estatus_atencion="ATENDIDO", fecha_atencion="2026-11-12")
    cc = add(naturaleza="CC", requiere_respuesta=False)
    cancelled = add(estatus_atencion="CANCELADO")
    other = add(area_asignada="GSA", numero_oficio="DCI/2")
    assert [
        r["semaforo"]["codigo"]
        for r in (overdue, critical, soon, backlog, recent, future, closed, cc, cancelled)
    ] == [
        "ROJO_VENCIDO",
        "SIN_PLAZO_CRITICO",
        "AMBAR_CRITICO_48H",
        "REZAGO_SIN_PLAZO",
        "PENDIENTE_SIN_PLAZO",
        "VERDE_EN_TIEMPO",
        "AZUL_ATENDIDO",
        "GRIS_INFORMATIVO",
        "GRIS_INFORMATIVO",
    ]
    assert overdue["semaforo"]["dias_atraso_habiles"] == 1
    assert soon["semaforo"]["dias_restantes_habiles"] == 2
    assert backlog["semaforo"]["dias_habiles_desde_recepcion"] >= 10
    summary = "/api/alertas/resumen"

    def view(headers):
        return client.get(summary, headers=headers).json()

    ga = view(gai)
    assert [
        ga[k]
        for k in (
            "vencidos",
            "criticos_48h",
            "sin_plazo_critico",
            "rezago_silencioso",
            "total_urgentes_campana",
            "brecha_documental_entrada",
            "brecha_documental_acuse",
        )
    ] == [1, 1, 1, 1, 3, 6, 1]
    assert [r["id"] for r in ga["alertas_activas"]] == [
        overdue["id"],
        critical["id"],
        soon["id"],
        backlog["id"],
    ]
    assert set(ga["agrupado_por_area"]) == {"GAI"}
    assert ga["ultimo_turno_urgente"]["id"] == critical["id"]
    assert view(gsa)["ultimo_turno_urgente"]["id"] == other["id"]
    for headers in (auth, desk, auditor):
        global_summary = view(headers)
        assert global_summary["total_urgentes_campana"] == 4
        assert global_summary["agrupado_por_area"]["GAI"]["total_urgentes_campana"] == 3
    short = client.get(summary, headers=gai, params={"detalle": "false"}).json()
    assert short["alertas_activas"] == short["brechas"] == []
    assert short["total_urgentes_campana"] == 3

    remind = "/api/alertas/recordatorio-express"
    ids = [r["id"] for r in (overdue, critical, soon, backlog)]
    selection = {"area": "GAI", "responsable": "mario", "oficio_ids": ids}
    assert client.post(remind, headers=gsa, json=selection).status_code == 403
    assert client.post(remind, headers=gai, json={"oficio_ids": [other["id"]]}).status_code == 403
    path = f"/api/oficios/{overdue['id']}"
    preview = client.post(remind, headers=auditor, json=selection).json()
    assert preview["registrado"] is False and preview["oficio_ids"] == [overdue["id"], soon["id"]]
    assert client.get(path, headers=gai).json()["version"] == 1
    assert (
        client.post(remind, headers=gai, json={**selection, "responsable": "DIFERENTE"}).json()[
            "incluidos"
        ]
        == 0
    )
    result = client.post(remind, headers=gai, json=selection).json()
    assert result["registrado"] and result["incluidos"] == 2
    for value in (
        "13/11/2026",
        overdue["folio_ssg"],
        overdue["numero_oficio"],
        "ESTÁNDAR",
        "12/11/2026",
        overdue["asunto"],
    ):
        assert value in result["texto"]
    updated = client.get(path, headers=gai).json()
    assert (
        updated["ultimo_recordatorio_at"]
        and updated["recordatorios_count"] == 1
        and updated["version"] == 2
    )
    action = {"version": 2, "motivo": "Pendiente de reunión"}
    for denied in (gsa, auditor):
        assert (
            client.post(path + "/posponer-alerta", headers=denied, json=action).status_code == 403
        )
    assert (
        client.post(
            path + "/posponer-alerta", headers=gai, json={**action, "motivo": "  corto "}
        ).status_code
        == 422
    )
    saved = client.post(path + "/posponer-alerta", headers=gai, json=action).json()
    assert saved["alerta_pospuesta_hasta"] == "2026-11-17"
    stale = client.post(path + "/posponer-alerta", headers=gai, json=action)
    assert stale.status_code == 409 and stale.json()["detail"]["current"]["version"] == 3
    after = view(gai)
    assert after["vencidos"] == 1 and after["total_urgentes_campana"] == 2
    assert after["ultimo_turno_urgente"] == ga["ultimo_turno_urgente"]
    assert overdue["id"] not in [r["id"] for r in after["alertas_activas"]]
    assert (
        client.post(remind, headers=gai, json={"oficio_ids": [overdue["id"]]}).json()["incluidos"]
        == 0
    )
    logs = client.get(path + "/historial", headers=gai).json()
    assert sum(e["action"] == "RECORDATORIO_ENVIADO" for e in logs) == 1
    event = next(e for e in logs if e["action"] == "ALERTA_POSPUESTA")
    assert (
        event["actor_username"] == "gai"
        and event["after_json"]["alerta_pospuesta_motivo"] == action["motivo"]
    )
    clock[0] = date(2026, 11, 17)
    assert overdue["id"] in [r["id"] for r in view(gai)["alertas_activas"]]


def test_atomic_pdf_search_and_dispositions(client, auth, payload, clock):
    data = {
        **payload,
        "numero_oficio": "OIC/ÚNICO",
        "asunto": "Revisión de pólizas",
        "firmante_nombre": "Ramírez",
        "dirigido_nombre": "Peña",
        "observaciones_fisicas": "Carátula",
        "responsables_detalle": "Andrés",
    }
    path = "/api/oficios/con-documento"

    def upload(content):
        return client.post(
            path,
            headers=auth,
            data={"datos": json.dumps(data)},
            files={"file": ("oficio.pdf", content, "application/pdf")},
        )

    failed = upload(b"archivo sin contenido PDF")
    assert failed.status_code == 422
    assert client.get("/api/oficios/next-folio", headers=auth).json()["folio_ssg"] == "SSG001"
    stored = upload(tiny_pdf())
    assert stored.status_code == 201, stored.text
    row = stored.json()
    assert row["documento_entrada_disponible"] and not row["falta_pdf_entrada"]
    other = create(
        client, auth, {**payload, "fecha_recepcion": "2026-11-12", "plazo_tipo": "SIN_PLAZO"}
    )

    def search(**params):
        return client.get("/api/oficios", params=params, headers=auth).json()

    for q in ("ssg001", "oic/unico", "REVISION", "ramirez", "pena", "andres", "caratula"):
        result = search(
            q=q,
            nivel_riesgo="CRITICO",
            area="GAI",
            doc_status="con_entrada",
            naturaleza="ORIGINAL",
            fecha_desde="2026-11-06",
            fecha_hasta="2026-11-06",
            semaforo="vencidos",
            sort_by="urgencia_asc",
        )
        assert result["total"] == 1 and result["items"][0]["id"] == row["id"]
    assert search(q="revision", doc_status="sin_entrada")["total"] == 0
    assert search(q="revision", fecha_desde="2026-11-07")["total"] == 0
    assert search(sort_by="recepcion_desc")["items"][0]["id"] == other["id"]
    assert search(sort_by="urgencia_asc")["items"][0]["id"] == row["id"]
    prefix = f"/api/oficios/{row['id']}"
    response = client.post(
        prefix + "/atencion",
        headers=auth,
        data={"version": row["version"], "nota_atencion": "Atención con acuse"},
        files={"file": ("acuse.pdf", tiny_pdf(), "application/pdf")},
    )
    assert response.status_code == 200 and not response.json()["falta_acuse_respuesta"]
    for suffix in ("documento-entrada", "acuse-respuesta"):
        assert (
            client.get(
                prefix + "/" + suffix, params={"token": auth["Authorization"].split()[1]}
            ).status_code
            == 401
        )
        for disposition in ("inline", "attachment"):
            pdf = client.get(
                prefix + "/" + suffix,
                params={} if disposition == "inline" else {"disposition": disposition},
                headers=auth,
            )
            assert (
                pdf.content.startswith(b"%PDF-")
                and pdf.headers["content-type"] == "application/pdf"
            )
            assert pdf.headers["content-disposition"].startswith(disposition + ";")
            assert (
                pdf.headers["cache-control"] == "no-store"
                and pdf.headers["x-content-type-options"] == "nosniff"
            )
            assert (
                pdf.headers["x-frame-options"] == "SAMEORIGIN"
                and pdf.headers["content-security-policy"] == "frame-ancestors 'self'"
            )
    assert search(doc_status="con_acuse")["total"] == 1
    report = client.get("/api/reportes/alertas-pdf", headers=auth)
    page = PdfReader(BytesIO(report.content)).pages[0]
    assert list(page.mediabox) == [0, 0, 792, 612] and "RIESGO" in page.extract_text()


def test_backfill_preserves_timestamps_versions_and_manual_risk(client, auth, payload):
    first = create(client, auth, {**payload, "numero_oficio": "DCI/12"})
    manual = create(
        client,
        auth,
        {**payload, "numero_oficio": "OIC/2", "riesgo_manual": True, "nivel_riesgo": "ALTO"},
    )
    engine = client.app.state.engine
    with engine.begin() as conn:
        conn.execute(delete(SystemSetting).where(SystemSetting.key == "backfill_riesgo_v2"))
        conn.execute(
            update(Oficio)
            .where(Oficio.id == first["id"])
            .values(nivel_riesgo="ESTANDAR", updated_at=Oficio.updated_at)
        )
    migrate(engine)
    assert migrate(engine) == []
    for initial, risk in [(first, "CRITICO"), (manual, "ALTO")]:
        current = client.get(f"/api/oficios/{initial['id']}", headers=auth).json()
        assert current["nivel_riesgo"] == risk
        assert (
            current["updated_at"] == initial["updated_at"]
            and current["version"] == initial["version"]
        )
        assert current["asunto"] == initial["asunto"]


def test_imported_real_institutional_risk(real_client):
    with real_client.app.state.sessions() as db:
        rows = list(db.scalars(select(Oficio).where(Oficio.id <= 962)))
        assert len(rows) == 962
        matches = {key: 0 for key in ("OIC/", "UJ/", "DCI/", "SHCP")}
        for row in rows:
            assert row.nivel_riesgo == classify_risk(row) and not row.riesgo_manual
            combined = " ".join(
                fold(getattr(row, name))
                for name in ("numero_oficio", "firmante_nombre", "firmante_cargo", "asunto")
            )
            for key in matches:
                if key in combined:
                    assert row.nivel_riesgo == "CRITICO", row.folio_ssg
                    matches[key] += 1
        assert all(matches.values()), matches
