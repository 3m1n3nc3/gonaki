from datetime import date, datetime

from geoalchemy2 import Geometry
from geoalchemy2.shape import from_shape, to_shape
from sqlalchemy import ARRAY, BigInteger, Boolean, Date, Float, ForeignKey, Integer, LargeBinary, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship
from sqlalchemy.sql import func
from sqlalchemy.types import DateTime

from gonaki.core.crops import CropCalendar, GrowthStatus, Season
from gonaki.core.geo import FieldShape


class Base(DeclarativeBase):
    type_annotation_map = {datetime: DateTime(timezone=True), dict: JSONB}


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    phone: Mapped[str] = mapped_column(Text, unique=True)
    name: Mapped[str | None] = mapped_column(Text)
    lang: Mapped[str] = mapped_column(Text, default="ha")
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False)
    fiber_pubkey: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class LoginCode(Base):
    __tablename__ = "login_codes"

    phone: Mapped[str] = mapped_column(Text, primary_key=True)
    code_hash: Mapped[str] = mapped_column(Text)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    expires_at: Mapped[datetime]


class Field(Base):
    __tablename__ = "fields"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    name: Mapped[str] = mapped_column(Text)
    crop: Mapped[str] = mapped_column(Text)
    season: Mapped[str] = mapped_column(Text)
    planted_on: Mapped[date | None] = mapped_column(Date)
    boundary = mapped_column(Geometry("POLYGON", srid=4326, spatial_index=False))
    hectares: Mapped[float] = mapped_column(Float)
    mgrs_tile: Mapped[str] = mapped_column(Text)
    auto_scan: Mapped[bool] = mapped_column(Boolean, default=False)
    auto_scan_days: Mapped[int] = mapped_column(Integer, default=5)
    alert_on_change_only: Mapped[bool] = mapped_column(Boolean, default=True)
    next_auto_scan_on: Mapped[date | None] = mapped_column(Date)
    caretaker_bonus_ngn: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    owner: Mapped[User] = relationship()

    def shape(self) -> FieldShape:
        return FieldShape(to_shape(self.boundary))

    def reshape(self, shape: FieldShape) -> None:
        self.boundary = from_shape(shape.polygon, srid=4326)
        self.hectares = shape.hectares
        self.mgrs_tile = shape.mgrs_tile

    def growth(self, on: date) -> GrowthStatus:
        """Where the crop is in its season on a date, assuming the usual planting date when none was given."""
        calendar = CropCalendar.for_key(self.crop)
        planted = self.planted_on or calendar.crop.default_planting(Season(self.season), on)

        return calendar.status(planted, on)


class FieldCaretaker(Base):
    __tablename__ = "field_caretakers"

    field_id: Mapped[int] = mapped_column(ForeignKey("fields.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    user: Mapped[User] = relationship()


class CaretakerInvite(Base):
    __tablename__ = "caretaker_invites"

    token: Mapped[str] = mapped_column(Text, primary_key=True)
    field_id: Mapped[int] = mapped_column(ForeignKey("fields.id", ondelete="CASCADE"))
    expires_at: Mapped[datetime]
    used_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))


class Payment(Base):
    __tablename__ = "payments"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    field_id: Mapped[int | None] = mapped_column(ForeignKey("fields.id", ondelete="SET NULL"))
    purpose: Mapped[str] = mapped_column(Text)
    direction: Mapped[str] = mapped_column(Text)
    amount_ngn: Mapped[int] = mapped_column(Integer)
    amount_shannons: Mapped[int] = mapped_column(BigInteger)
    rail: Mapped[str] = mapped_column(Text, default="fiber")
    rail_ref: Mapped[str | None] = mapped_column(Text)
    request: Mapped[str | None] = mapped_column(Text)
    counterparty: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, default="pending")
    expires_at: Mapped[datetime | None]
    settle_ms: Mapped[int | None] = mapped_column(Integer)
    error: Mapped[str | None] = mapped_column(Text)
    scan_id: Mapped[int | None] = mapped_column(ForeignKey("scans.id", ondelete="SET NULL"))
    budget_id: Mapped[int | None] = mapped_column(ForeignKey("budgets.id", ondelete="SET NULL"))
    refund_of: Mapped[int | None] = mapped_column(ForeignKey("payments.id"))
    checked_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    settled_at: Mapped[datetime | None]


class Scan(Base):
    __tablename__ = "scans"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    field_id: Mapped[int] = mapped_column(ForeignKey("fields.id", ondelete="CASCADE"))
    trigger: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text)
    scene_id: Mapped[str | None] = mapped_column(Text)
    acquired_at: Mapped[datetime | None]
    cloud_fraction: Mapped[float | None] = mapped_column(Float)
    price_ngn: Mapped[int] = mapped_column(Integer, default=0)
    payment_id: Mapped[int | None] = mapped_column(ForeignKey("payments.id"))
    previous_scan_id: Mapped[int | None] = mapped_column(ForeignKey("scans.id"))
    growth: Mapped[dict | None]
    summary: Mapped[dict | None]
    image_corners: Mapped[list | None] = mapped_column(JSONB)
    health_png: Mapped[bytes | None] = mapped_column(LargeBinary, deferred=True)
    change_png: Mapped[bytes | None] = mapped_column(LargeBinary, deferred=True)
    ndvi_grid: Mapped[bytes | None] = mapped_column(LargeBinary, deferred=True)
    error: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    completed_at: Mapped[datetime | None]

    field: Mapped[Field] = relationship()
    payment: Mapped[Payment | None] = relationship(foreign_keys=[payment_id])
    report: Mapped["Report | None"] = relationship(back_populates="scan", uselist=False)


class Report(Base):
    __tablename__ = "reports"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    scan_id: Mapped[int] = mapped_column(ForeignKey("scans.id", ondelete="CASCADE"), unique=True)
    status: Mapped[str] = mapped_column(Text)
    severity: Mapped[str | None] = mapped_column(Text)
    content: Mapped[dict | None]
    model: Mapped[str | None] = mapped_column(Text)
    error: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    scan: Mapped[Scan] = relationship(back_populates="report")


class Budget(Base):
    __tablename__ = "budgets"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    field_id: Mapped[int] = mapped_column(ForeignKey("fields.id", ondelete="CASCADE"))
    cap_ngn: Mapped[int] = mapped_column(Integer)
    balance_ngn: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(Text)
    funding_payment_id: Mapped[int | None] = mapped_column(ForeignKey("payments.id"))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    closed_at: Mapped[datetime | None]

    field: Mapped[Field] = relationship()


class BudgetEntry(Base):
    __tablename__ = "budget_entries"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    budget_id: Mapped[int] = mapped_column(ForeignKey("budgets.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(Text)
    amount_ngn: Mapped[int] = mapped_column(Integer)
    scan_id: Mapped[int | None] = mapped_column(ForeignKey("scans.id"))
    payment_id: Mapped[int | None] = mapped_column(ForeignKey("payments.id"))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class Job(Base):
    __tablename__ = "jobs"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    kind: Mapped[str] = mapped_column(Text)
    payload: Mapped[dict] = mapped_column(JSONB, default=dict)
    status: Mapped[str] = mapped_column(Text, default="queued")
    dedupe_key: Mapped[str | None] = mapped_column(Text)
    run_after: Mapped[datetime] = mapped_column(server_default=func.now())
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    max_attempts: Mapped[int] = mapped_column(Integer, default=3)
    locked_at: Mapped[datetime | None]
    last_error: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    finished_at: Mapped[datetime | None]


class PestCalendarEntry(Base):
    __tablename__ = "pest_calendar"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    crop: Mapped[str] = mapped_column(Text)
    name: Mapped[str] = mapped_column(Text)
    name_ha: Mapped[str] = mapped_column(Text)
    kind: Mapped[str] = mapped_column(Text)
    months: Mapped[list[int]] = mapped_column(ARRAY(Integer))
    region: Mapped[str] = mapped_column(Text, default="Northern Nigeria")
    signs: Mapped[str] = mapped_column(Text)
    checks: Mapped[str] = mapped_column(Text)
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class OutbreakAlert(Base):
    __tablename__ = "outbreak_alerts"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    crop: Mapped[str] = mapped_column(Text)
    centre = mapped_column(Geometry("POINT", srid=4326, spatial_index=False))
    radius_km: Mapped[float] = mapped_column(Float)
    fields_weakened: Mapped[int] = mapped_column(Integer)
    fields_total: Mapped[int] = mapped_column(Integer)
    likely_pest_id: Mapped[int | None] = mapped_column(ForeignKey("pest_calendar.id"))
    summary: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    likely_pest: Mapped[PestCalendarEntry | None] = relationship()

    @property
    def centre_point(self) -> tuple[float, float]:
        point = to_shape(self.centre)
        return point.x, point.y


class OutbreakAlertField(Base):
    __tablename__ = "outbreak_alert_fields"

    alert_id: Mapped[int] = mapped_column(ForeignKey("outbreak_alerts.id", ondelete="CASCADE"), primary_key=True)
    field_id: Mapped[int] = mapped_column(ForeignKey("fields.id", ondelete="CASCADE"), primary_key=True)
    weakened: Mapped[bool] = mapped_column(Boolean)


class AppSetting(Base):
    __tablename__ = "app_settings"

    key: Mapped[str] = mapped_column(Text, primary_key=True)
    value: Mapped[dict] = mapped_column(JSONB)
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())
