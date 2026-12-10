from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, model_validator
from pydantic import Field as PydanticField

from gonaki.core.crops import CROPS
from gonaki.core.geo import FieldShape
from gonaki.db.models import Field, Payment, Report, Scan, User

MAX_PAGE = 50


class Page(BaseModel):
    """Cursor page: pass next_before_id back as before_id for older items."""

    next_before_id: int | None = None


class CodeRequest(BaseModel):
    phone: str


class CodeSent(BaseModel):
    phone: str
    demo_code: str | None = None


class VerifyRequest(BaseModel):
    phone: str
    code: str
    lang: Literal["ha", "en"] | None = None


class UserOut(BaseModel):
    id: int
    phone: str
    name: str | None
    lang: str
    is_admin: bool
    fiber_pubkey: str | None

    @classmethod
    def of(cls, user: User) -> "UserOut":
        return cls.model_validate(user, from_attributes=True)


class Session(BaseModel):
    token: str
    user: UserOut


class UserUpdate(BaseModel):
    name: str | None = PydanticField(default=None, max_length=80)
    lang: Literal["ha", "en"] | None = None
    fiber_pubkey: str | None = PydanticField(default=None, pattern=r"^0[23][0-9a-f]{64}$")

    def changes(self) -> dict:
        """Fields the request set. Only name and wallet can be cleared."""
        return {k: v for k, v in self.model_dump(exclude_unset=True).items() if v is not None or k in ("name", "fiber_pubkey")}


class Pin(BaseModel):
    lon: float = PydanticField(ge=-180, le=180)
    lat: float = PydanticField(ge=-90, le=90)
    hectares: float = PydanticField(gt=0, le=500)


class FieldCreate(BaseModel):
    name: str = PydanticField(min_length=1, max_length=80)
    crop: str
    season: Literal["rainy", "dry"]
    planted_on: date | None = None
    boundary: dict | None = None
    pin: Pin | None = None

    @model_validator(mode="after")
    def check(self) -> "FieldCreate":
        if self.crop not in CROPS:
            raise ValueError(f"Unknown crop {self.crop}")
        if self.season not in CROPS[self.crop].seasons:
            raise ValueError(f"{CROPS[self.crop].name} is not grown in the {self.season} season here")
        if (self.boundary is None) == (self.pin is None):
            raise ValueError("Draw the field, or drop a pin and set its size")
        return self


class FieldUpdate(BaseModel):
    name: str | None = PydanticField(default=None, min_length=1, max_length=80)
    crop: str | None = None
    season: Literal["rainy", "dry"] | None = None
    planted_on: date | None = None
    boundary: dict | None = None
    auto_scan_days: int | None = PydanticField(default=None, ge=3, le=30)
    alert_on_change_only: bool | None = None
    caretaker_bonus_ngn: int | None = PydanticField(default=None, ge=0, le=100_000)

    @model_validator(mode="after")
    def check(self) -> "FieldUpdate":
        if self.crop is not None and self.crop not in CROPS:
            raise ValueError(f"Unknown crop {self.crop}")
        return self

    def changes(self) -> dict:
        """Fields the request set, leaving out the outline. Only the planting date can be cleared."""
        return {k: v for k, v in self.model_dump(exclude_unset=True, exclude={"boundary"}).items()
                if v is not None or k == "planted_on"}

    def apply_to(self, field: Field) -> None:
        """Changes the field, checking the crop and season still go together and the new outline is usable.

        Raises ValueError (FieldShapeError for the outline) before anything is changed.
        """
        changes = self.changes()
        crop = CROPS[changes.get("crop", field.crop)]
        season = changes.get("season", field.season)
        if season not in crop.seasons:
            raise ValueError(f"{crop.name} is not grown in the {season} season here")

        shape = FieldShape.from_geojson(self.boundary) if self.boundary is not None else None

        for key, value in changes.items():
            setattr(field, key, value)
        if shape is not None:
            field.reshape(shape)


class LatestScan(BaseModel):
    id: int
    acquired_at: datetime | None
    overall: str | None
    stressed_patch: dict | None


class FieldOut(BaseModel):
    id: int
    name: str
    crop: str
    season: str
    planted_on: date | None
    hectares: float
    boundary: dict
    auto_scan: bool
    auto_scan_days: int
    alert_on_change_only: bool
    next_auto_scan_on: date | None
    caretaker_bonus_ngn: int
    is_owner: bool
    growth: dict
    latest_scan: LatestScan | None = None

    @classmethod
    def of(cls, field: Field, viewer: User, latest: Scan | None = None) -> "FieldOut":
        growth = field.growth(date.today())

        return cls(
            id=field.id,
            name=field.name,
            crop=field.crop,
            season=field.season,
            planted_on=field.planted_on,
            hectares=round(field.hectares, 2),
            boundary=field.shape().geojson(),
            auto_scan=field.auto_scan,
            auto_scan_days=field.auto_scan_days,
            alert_on_change_only=field.alert_on_change_only,
            next_auto_scan_on=field.next_auto_scan_on,
            caretaker_bonus_ngn=field.caretaker_bonus_ngn,
            is_owner=field.owner_id == viewer.id,
            growth={"stage": growth.stage.value, "label_en": growth.label("en"), "label_ha": growth.label("ha"),
                    "week": growth.week, "total_weeks": growth.total_weeks},
            latest_scan=LatestScan(
                id=latest.id,
                acquired_at=latest.acquired_at,
                overall=(latest.summary or {}).get("overall"),
                stressed_patch=(latest.summary or {}).get("stressed_patch"),
            ) if latest else None,
        )


class FieldPage(Page):
    items: list[FieldOut]


class QuoteOut(BaseModel):
    available: bool
    price_ngn: int
    price_ckb: float
    scene_date: datetime | None
    cloud_percent: float | None
    skipped_scenes: int


class PaymentOut(BaseModel):
    id: int
    purpose: str
    direction: str
    amount_ngn: int
    amount_ckb: float
    status: str
    request: str | None
    field_id: int | None
    settle_ms: int | None
    created_at: datetime
    settled_at: datetime | None
    expires_at: datetime | None

    @classmethod
    def of(cls, payment: Payment) -> "PaymentOut":
        return cls(
            id=payment.id,
            purpose=payment.purpose,
            direction=payment.direction,
            amount_ngn=payment.amount_ngn,
            amount_ckb=payment.amount_shannons / 100_000_000,
            status=payment.status,
            request=payment.request if payment.status == "pending" else None,
            field_id=payment.field_id,
            settle_ms=payment.settle_ms,
            created_at=payment.created_at,
            settled_at=payment.settled_at,
            expires_at=payment.expires_at,
        )


class PaymentPage(Page):
    items: list[PaymentOut]


class ConfirmRequest(BaseModel):
    settle_ms: int | None = PydanticField(default=None, ge=0)


class ReportOut(BaseModel):
    status: str
    severity: str | None
    content: dict | None

    @classmethod
    def of(cls, report: Report | None) -> "ReportOut | None":
        return cls(status=report.status, severity=report.severity, content=report.content) if report else None


class ScanOut(BaseModel):
    id: int
    field_id: int
    trigger: str
    status: str
    scene_id: str | None
    acquired_at: datetime | None
    cloud_fraction: float | None
    price_ngn: int
    growth: dict | None
    summary: dict | None
    image_corners: list | None
    health_url: str | None
    change_url: str | None
    payment: PaymentOut | None
    report: ReportOut | None
    created_at: datetime

    @classmethod
    def of(cls, scan: Scan, image_token: str | None) -> "ScanOut":
        done = scan.status == "done" and image_token is not None

        return cls(
            id=scan.id,
            field_id=scan.field_id,
            trigger=scan.trigger,
            status=scan.status,
            scene_id=scan.scene_id,
            acquired_at=scan.acquired_at,
            cloud_fraction=scan.cloud_fraction,
            price_ngn=scan.price_ngn,
            growth=scan.growth,
            summary=scan.summary,
            image_corners=scan.image_corners,
            health_url=f"/scans/{scan.id}/health.png?t={image_token}" if done else None,
            change_url=f"/scans/{scan.id}/change.png?t={image_token}" if done and scan.previous_scan_id else None,
            payment=PaymentOut.of(scan.payment) if scan.payment else None,
            report=ReportOut.of(scan.report),
            created_at=scan.created_at,
        )


class ScanPage(Page):
    items: list[ScanOut]


class BudgetRequest(BaseModel):
    cap_ngn: int = PydanticField(ge=100, le=1_000_000)
    auto_scan_days: int = PydanticField(default=5, ge=3, le=30)


class BudgetOut(BaseModel):
    id: int
    cap_ngn: int
    balance_ngn: int
    status: str
    funding_payment: PaymentOut | None


class HistoryPoint(BaseModel):
    date: date
    mean_ndvi: float | None
    zones: dict
    overall: str | None
    scan_id: int
    trigger: str
    status: str
    price_ngn: int


class HistoryOut(BaseModel):
    planted_on: date
    typical: list[tuple[date, float]]
    scans: list[HistoryPoint]
    spent_ngn: int


class InviteOut(BaseModel):
    token: str
    expires_at: datetime


class CaretakerOut(BaseModel):
    id: int
    name: str | None
    phone: str
    has_wallet: bool


class AlertOut(BaseModel):
    id: int
    crop: str
    lon: float
    lat: float
    radius_km: float
    fields_weakened: int
    fields_total: int
    summary: str | None
    likely_pest: dict | None
    my_field_ids: list[int] = []
    created_at: datetime


class AlertPage(Page):
    items: list[AlertOut]


class PestEntry(BaseModel):
    id: int | None = None
    crop: str
    name: str = PydanticField(min_length=2, max_length=120)
    name_ha: str = PydanticField(min_length=2, max_length=120)
    kind: Literal["pest", "disease", "weed"]
    months: list[int] = PydanticField(min_length=1, max_length=12)
    region: str = "Northern Nigeria"
    signs: str = PydanticField(max_length=600)
    checks: str = PydanticField(max_length=600)
    active: bool = True

    @model_validator(mode="after")
    def check(self) -> "PestEntry":
        if self.crop not in CROPS:
            raise ValueError(f"Unknown crop {self.crop}")
        if any(m < 1 or m > 12 for m in self.months):
            raise ValueError("Months run from 1 to 12")
        return self
