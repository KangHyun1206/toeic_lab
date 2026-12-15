import json
from datetime import date

import pytest
from fastapi.testclient import TestClient

from app import clock, config, database
from app.migrate import run_migrations

HDR = {"X-TOEIC-Lab": "1"}


@pytest.fixture()
def tmp_data(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DB_PATH", tmp_path / "test.db")
    monkeypatch.setattr(config, "BACKUP_DIR", tmp_path / "backups")
    database.reset_engine()
    run_migrations()
    clock.set_today(date(2026, 12, 1))
    yield tmp_path
    clock.set_today(None)
    database.engine.dispose()


@pytest.fixture()
def client(tmp_data):
    from app.main import app

    with TestClient(app, base_url="http://127.0.0.1:8000") as c:
        c.headers.update(HDR)
        yield c


@pytest.fixture()
def sample(client):
    r = client.post("/api/sample/load")
    assert r.status_code == 200, r.text
    return r.json()


def sample_items():
    return json.loads(config.SAMPLE_DATA_PATH.read_text(encoding="utf-8"))["words"]
