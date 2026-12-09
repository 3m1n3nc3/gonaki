from functools import lru_cache

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime settings shared by the API and the worker, read from the environment."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://gonaki:gonaki@localhost:5432/gonaki"
    jwt_secret: str = "change-me"
    jwt_ttl_days: int = 30
    demo_mode: bool = True
    admin_phones: str = ""
    cors_origins: str = "http://localhost:3000"
    cors_origin_regex: str = ""

    fiber_rpc_url: str = "http://127.0.0.1:8227"
    fiber_rpc_token: str = ""
    fiber_public_peer: str = ""
    fiber_currency: str = "Fibt"
    fiber_invoice_expiry_seconds: int = 900

    ngn_per_ckb: float = 9.0
    price_per_hectare_ngn: int = 60
    min_scan_price_ngn: int = 100

    sentinel_bucket_url: str = "https://sentinel-cogs.s3.us-west-2.amazonaws.com"
    scene_lookback_days: int = 45
    max_field_cloud_fraction: float = 0.1

    report_provider: str = "anthropic"
    anthropic_api_key: str = ""
    report_model: str = "claude-opus-5-5"
    cloudflare_account_id: str = ""
    cloudflare_api_token: str = ""
    workers_ai_model: str = "@cf/meta/llama-3.3-70b-instruct-fp8-fast"

    worker_poll_seconds: float = 2.0
    scheduler_interval_seconds: int = 300

    @field_validator("database_url")
    @classmethod
    def use_psycopg(cls, url: str) -> str:
        """Accepts the plain postgres:// URLs hosting providers hand out."""
        for prefix in ("postgres://", "postgresql://"):
            if url.startswith(prefix):
                return "postgresql+psycopg://" + url.removeprefix(prefix)

        return url

    @property
    def admin_phone_list(self) -> list[str]:
        return [p.strip() for p in self.admin_phones.split(",") if p.strip()]

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
