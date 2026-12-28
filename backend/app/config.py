from functools import lru_cache

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Configuration lue dans l'environnement ou dans `.env`. Aucun secret par défaut."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str
    jwt_secret: str = Field(min_length=32)
    jwt_minutes: int = 480
    frontend_origins: str = "http://localhost:5190"

    # Nombre de relais de confiance devant l'API. 0 : l'adresse du client est lue directement.
    trusted_proxy_hops: int = Field(default=0, ge=0, le=5)

    risk_enabled: bool = True
    exchange_enabled: bool = True
    # Lecture médicale EDS-NLP : environ 170 Mo de mémoire. Sans elle, le lexique travaille seul.
    medical_nlp_enabled: bool = True
    external_apis_enabled: bool = True
    external_timeout_seconds: float = 2.5

    @field_validator("database_url")
    @classmethod
    def use_psycopg(cls, value: str) -> str:
        # Neon et Render fournissent une adresse en postgresql:// ou postgres://.
        for prefix in ("postgresql://", "postgres://"):
            if value.startswith(prefix):
                return "postgresql+psycopg://" + value.removeprefix(prefix)
        return value

    @property
    def cors_origins(self) -> list[str]:
        return [o.strip().rstrip("/") for o in self.frontend_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
