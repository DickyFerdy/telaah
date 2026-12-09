from pathlib import Path

import pytest
from app.core.config import (
    AI_STUDIO_BASE_URL,
    BACKEND_ENV_FILE,
    REPO_ROOT,
    ROOT_ENV_FILE,
    VERTEX_AI_BASE_URL,
    Settings,
)

GEMINI_ENV_KEYS = (
    "GEMINI_API_KEY",
    "GEMINI_PROVIDER",
    "GEMINI_BASE_URL",
    "GEMINI_CHAT_MODEL",
    "GEMINI_RERANK_MODEL",
    "GEMINI_EMBEDDING_MODEL",
    "GEMINI_EMBEDDING_DIM",
)


def _clear_gemini_env(monkeypatch: pytest.MonkeyPatch) -> None:
    for key in GEMINI_ENV_KEYS:
        monkeypatch.delenv(key, raising=False)


def test_root_env_file_is_absolute_and_registered() -> None:
    assert ROOT_ENV_FILE.is_absolute()
    assert ROOT_ENV_FILE == REPO_ROOT / ".env"
    assert BACKEND_ENV_FILE == REPO_ROOT / "backend" / ".env"

    env_files = Settings.model_config.get("env_file")
    assert isinstance(env_files, tuple)
    assert ROOT_ENV_FILE in env_files
    assert BACKEND_ENV_FILE in env_files


def test_env_loading_works_when_cwd_is_backend(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    _clear_gemini_env(monkeypatch)
    monkeypatch.chdir(REPO_ROOT / "backend")

    custom_env = tmp_path / ".env"
    custom_env.write_text(
        "GEMINI_PROVIDER=vertex_ai\n"
        "GEMINI_CHAT_MODEL=gemini-custom-flash\n"
        "GEMINI_EMBEDDING_DIM=1536\n",
        encoding="utf-8",
    )

    loaded = Settings(_env_file=custom_env)
    assert loaded.gemini_provider == "vertex_ai"
    assert loaded.gemini_chat_model == "gemini-custom-flash"
    assert loaded.gemini_embedding_dim == 1536

    # Pastikan inisialisasi Settings() default dari dalam backend/ tetap berhasil tanpa error
    default_from_backend = Settings()
    assert default_from_backend.app_name == "Telaah"


def test_resolved_gemini_base_url(monkeypatch: pytest.MonkeyPatch) -> None:
    _clear_gemini_env(monkeypatch)

    vertex_settings = Settings(_env_file=None, gemini_provider="vertex_ai")
    assert vertex_settings.resolved_gemini_base_url == VERTEX_AI_BASE_URL

    studio_settings = Settings(_env_file=None, gemini_provider="ai_studio")
    assert studio_settings.resolved_gemini_base_url == AI_STUDIO_BASE_URL

    override_settings = Settings(
        _env_file=None,
        gemini_provider="vertex_ai",
        gemini_base_url="https://custom-proxy.example.com/v1/models///",
    )
    assert (
        override_settings.resolved_gemini_base_url
        == "https://custom-proxy.example.com/v1/models"
    )


def test_build_gemini_model_url(monkeypatch: pytest.MonkeyPatch) -> None:
    _clear_gemini_env(monkeypatch)
    s = Settings(_env_file=None, gemini_provider="vertex_ai")

    assert (
        s.build_gemini_model_url("gemini-2.5-flash", "streamGenerateContent")
        == f"{VERTEX_AI_BASE_URL}/gemini-2.5-flash:streamGenerateContent"
    )
    assert (
        s.build_gemini_model_url("models/gemini-embedding-001", ":predict")
        == f"{VERTEX_AI_BASE_URL}/gemini-embedding-001:predict"
    )


def test_default_gemini_models_and_embedding_dim(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _clear_gemini_env(monkeypatch)
    s = Settings(_env_file=None)

    assert s.gemini_provider == "ai_studio"
    assert s.gemini_chat_model == "gemini-3.5-flash-lite"
    assert s.gemini_rerank_model == "gemini-3.5-flash-lite"
    assert s.gemini_embedding_model == "gemini-embedding-001"
    assert s.gemini_embedding_dim == 768
