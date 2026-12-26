"""Tests for optional same-origin static frontend serving."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.main import create_app


def make_dist(tmp_path: Path) -> Path:
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<!doctype html><title>PharmaMind</title>", encoding="utf-8")
    (dist / "assets" / "app.js").write_text("console.log('ok')", encoding="utf-8")
    (dist / "favicon.svg").write_text("<svg></svg>", encoding="utf-8")
    return dist


def test_frontend_static_serving_and_spa_fallback(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    dist = make_dist(tmp_path)
    (tmp_path / "secret.txt").write_text("top secret", encoding="utf-8")
    monkeypatch.setattr(get_settings(), "frontend_dist_dir", dist)

    with TestClient(create_app()) as client:
        root = client.get("/")
        assert root.status_code == 200
        assert "PharmaMind" in root.text

        deep_link = client.get("/intelligence")
        assert deep_link.status_code == 200
        assert "PharmaMind" in deep_link.text

        asset = client.get("/assets/app.js")
        assert asset.status_code == 200
        assert "console.log" in asset.text

        favicon = client.get("/favicon.svg")
        assert favicon.status_code == 200
        assert "<svg" in favicon.text

        health = client.get("/api/v1/health")
        assert health.status_code == 200
        assert health.headers["cache-control"] == "no-store"

        missing_api = client.get("/api/v1/not-a-real-route")
        assert missing_api.status_code == 404
        assert "detail" in missing_api.json()

        traversal = client.get("/%2e%2e/secret.txt")
        assert traversal.status_code == 404
        assert "top secret" not in traversal.text


def test_invalid_frontend_dist_dir_fails_fast(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(get_settings(), "frontend_dist_dir", tmp_path / "missing")

    with pytest.raises(RuntimeError, match="FRONTEND_DIST_DIR"):
        create_app()
