import math
from dataclasses import dataclass

SHANNONS_PER_CKB = 100_000_000


@dataclass(frozen=True)
class Price:
    naira: int
    shannons: int

    @property
    def ckb(self) -> float:
        return self.shannons / SHANNONS_PER_CKB


class ScanPricer:
    """Prices scans by field area in naira and converts naira to CKB at the current rate."""

    def __init__(self, naira_per_hectare: int, minimum_naira: int, naira_per_ckb: float):
        self.naira_per_hectare = naira_per_hectare
        self.minimum_naira = minimum_naira
        self.naira_per_ckb = naira_per_ckb

    def scan(self, hectares: float) -> Price:
        naira = max(self.minimum_naira, math.ceil(hectares * self.naira_per_hectare / 10) * 10)
        return self.naira(naira)

    def naira(self, amount: int) -> Price:
        return Price(naira=amount, shannons=self.to_shannons(amount))

    def to_shannons(self, naira: int) -> int:
        return math.ceil(naira / self.naira_per_ckb * SHANNONS_PER_CKB)

    def to_naira(self, shannons: int) -> int:
        return math.floor(shannons / SHANNONS_PER_CKB * self.naira_per_ckb)
