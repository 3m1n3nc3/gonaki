from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum


class PaymentRailError(RuntimeError):
    """The rail refused the request or could not be reached, so nothing moved."""


class PaymentOutcomeUnknown(PaymentRailError):
    """The request reached the rail but no answer came back, so money may have moved."""


class InvoiceState(StrEnum):
    OPEN = "open"
    RECEIVED = "received"
    PAID = "paid"
    EXPIRED = "expired"
    CANCELLED = "cancelled"


class TransferState(StrEnum):
    PENDING = "pending"
    SUCCEEDED = "succeeded"
    FAILED = "failed"


@dataclass(frozen=True)
class Invoice:
    ref: str
    request: str
    amount: int
    expires_at: datetime


@dataclass(frozen=True)
class Transfer:
    ref: str
    state: TransferState
    fee: int = 0
    error: str | None = None


class PaymentRail(ABC):
    """Moves money between Gonaki and its customers. Amounts are in the rail's smallest unit."""

    name: str

    @abstractmethod
    def create_invoice(self, amount: int, description: str, expiry_seconds: int) -> Invoice: ...

    @abstractmethod
    def invoice_state(self, ref: str) -> InvoiceState: ...

    @abstractmethod
    def send(self, destination: str, amount: int) -> Transfer: ...

    @abstractmethod
    def transfer_state(self, ref: str) -> Transfer: ...

    @abstractmethod
    def client_config(self) -> dict:
        """What a customer's app needs to reach Gonaki on this rail."""
