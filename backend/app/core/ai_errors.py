"""Pemetaan error terstruktur untuk layanan Gemini / Vertex AI API."""


class AIServiceError(RuntimeError):
    """Exception terstruktur untuk kegagalan panggilan layanan AI tanpa membocorkan rahasia."""

    def __init__(
        self,
        user_message: str,
        code: str = "ai_service_error",
        status_code: int = 502,
        upstream_status: int | None = None,
    ) -> None:
        super().__init__(user_message)
        self.user_message = user_message
        self.code = code
        self.status_code = status_code
        self.upstream_status = upstream_status


def missing_api_key_error() -> AIServiceError:
    """Error saat GEMINI_API_KEY belum diisi di luar mode testing."""
    return AIServiceError(
        user_message=(
            "GEMINI_API_KEY belum dikonfigurasi di .env. "
            "Silakan isi API key Gemini yang valid."
        ),
        code="missing_api_key",
        status_code=503,
    )


def build_ai_http_error(
    status_code: int,
    provider: str,
    model: str,
    detail: str = "",
) -> AIServiceError:
    """Memetakan status HTTP error dari Gemini/Vertex AI menjadi pesan yang jelas."""
    if status_code in {401, 403}:
        return AIServiceError(
            user_message=(
                f"Autentikasi Gemini API ditolak (HTTP {status_code}). "
                f"Periksa GEMINI_API_KEY, GEMINI_PROVIDER ('{provider}'), atau izin/billing akun Anda."
            ),
            code="auth_error",
            status_code=502,
            upstream_status=status_code,
        )

    if status_code == 404:
        return AIServiceError(
            user_message=(
                f"Model Gemini '{model}' tidak ditemukan pada provider '{provider}' (HTTP 404). "
                "Periksa konfigurasi nama model di .env."
            ),
            code="model_not_found",
            status_code=502,
            upstream_status=404,
        )

    if status_code == 429:
        return AIServiceError(
            user_message=(
                "Batas permintaan atau kuota Gemini API sedang tercapai (HTTP 429). "
                "Silakan coba lagi beberapa saat lagi."
            ),
            code="rate_limit",
            status_code=429,
            upstream_status=429,
        )

    if status_code >= 500:
        return AIServiceError(
            user_message=(
                f"Layanan Gemini API sedang mengalami gangguan sementara (HTTP {status_code}). "
                "Silakan coba lagi."
            ),
            code="upstream_error",
            status_code=502,
            upstream_status=status_code,
        )

    suffix = f" ({detail[:160].strip()})" if detail.strip() else ""
    return AIServiceError(
        user_message=f"Permintaan ke Gemini API gagal (HTTP {status_code}){suffix}.",
        code="upstream_error",
        status_code=502,
        upstream_status=status_code,
    )


def build_ai_network_error(exc: Exception) -> AIServiceError:
    """Error saat gagal menghubungi endpoint Gemini/Vertex AI karena timeout atau jaringan."""
    _ = exc
    return AIServiceError(
        user_message=(
            "Gagal terhubung ke layanan Gemini API (timeout atau gangguan jaringan). "
            "Periksa koneksi internet Anda dan coba lagi."
        ),
        code="network_error",
        status_code=503,
    )
