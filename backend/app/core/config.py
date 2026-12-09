from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[3]
ROOT_ENV_FILE = REPO_ROOT / ".env"
BACKEND_ENV_FILE = REPO_ROOT / "backend" / ".env"

VERTEX_AI_BASE_URL = "https://aiplatform.googleapis.com/v1/publishers/google/models"
AI_STUDIO_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models"


class Settings(BaseSettings):
    app_name: str = "Telaah"
    environment: str = "development"
    database_url: str = "postgresql+asyncpg://postgres:postgres@localhost:5432/telaah"
    gemini_api_key: str = ""
    gemini_provider: Literal["vertex_ai", "ai_studio"] = "ai_studio"
    gemini_base_url: str = ""
    gemini_chat_model: str = "gemini-3.5-flash-lite"
    gemini_rerank_model: str = "gemini-3.5-flash-lite"
    gemini_embedding_model: str = "gemini-embedding-001"
    gemini_embedding_dim: int = 768
    jwt_secret: str = "default_insecure_secret_key_change_in_production"
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 1440
    storage_path: str = "./storage/papers"
    cors_origins: list[str] = ["http://localhost:3000"]
    rate_limit_enabled: bool = True
    rate_limit_upload_max: int = 5
    rate_limit_upload_window_seconds: int = 60
    rate_limit_chat_max: int = 20
    rate_limit_chat_window_seconds: int = 60

    @property
    def resolved_gemini_base_url(self) -> str:
        """Menentukan base URL endpoint Gemini sesuai override atau provider aktif."""
        custom_url = self.gemini_base_url.strip()
        if custom_url:
            return custom_url.rstrip("/")
        if self.gemini_provider == "ai_studio":
            return AI_STUDIO_BASE_URL
        return VERTEX_AI_BASE_URL

    def build_gemini_model_url(self, model: str, action: str) -> str:
        """Membentuk URL endpoint model Gemini untuk aksi tertentu (mis. streamGenerateContent)."""
        clean_model = model.strip().removeprefix("models/")
        clean_action = action.strip().lstrip(":")
        return f"{self.resolved_gemini_base_url}/{clean_model}:{clean_action}"

    model_config = SettingsConfigDict(
        env_file=(ROOT_ENV_FILE, BACKEND_ENV_FILE),
        env_file_encoding="utf-8",
        extra="ignore",
    )


settings = Settings()
