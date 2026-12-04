from functools import lru_cache

from sqlalchemy.orm import Session

from gonaki.config import Settings, get_settings
from gonaki.core.pricing import ScanPricer
from gonaki.core.sentinel import FieldImagery, SceneCatalog
from gonaki.db.models import AppSetting
from gonaki.payments import PaymentService
from gonaki.payments.fiber import FiberRail, FiberRpc
from gonaki.services.bonuses import CaretakerBonuses
from gonaki.services.checkout import CheckoutService
from gonaki.services.scans import ScanService


@lru_cache
def scene_catalog() -> SceneCatalog:
    return SceneCatalog(get_settings().sentinel_bucket_url)


@lru_cache
def fiber_rail() -> FiberRail:
    settings = get_settings()
    return FiberRail(FiberRpc(settings.fiber_rpc_url, settings.fiber_rpc_token), settings.fiber_currency, settings.fiber_public_peer)


class Services:
    """Builds the domain services for one database session from settings and admin overrides."""

    NAIRA_PER_CKB_KEY = "naira_per_ckb"

    def __init__(self, session: Session, settings: Settings | None = None):
        self.session = session
        self.settings = settings or get_settings()

    def naira_per_ckb(self) -> float:
        override = self.session.get(AppSetting, self.NAIRA_PER_CKB_KEY)
        return float(override.value["rate"]) if override else self.settings.ngn_per_ckb

    def pricer(self) -> ScanPricer:
        return ScanPricer(self.settings.price_per_hectare_ngn, self.settings.min_scan_price_ngn, self.naira_per_ckb())

    def scans(self) -> ScanService:
        imagery = FieldImagery(scene_catalog(), self.settings.max_field_cloud_fraction)
        return ScanService(self.session, imagery, self.pricer(), self.settings.scene_lookback_days)

    def payments(self) -> PaymentService:
        return PaymentService(self.session, fiber_rail(), self.settings.fiber_invoice_expiry_seconds)

    def checkout(self) -> CheckoutService:
        return CheckoutService(self.session, self.scans(), self.payments())

    def bonuses(self) -> CaretakerBonuses:
        return CaretakerBonuses(self.session, self.payments(), self.pricer())
