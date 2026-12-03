from fastapi.testclient import TestClient

from app.api.main import app


def test_health_returns_ok():
    assert TestClient(app).get("/api/health").json() == {"status": "ok"}
