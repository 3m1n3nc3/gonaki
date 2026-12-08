from datetime import datetime, timezone

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import set_committed_value

from gonaki.db.models import Budget, BudgetEntry


class InsufficientBudget(Exception):
    pass


class BudgetLedger:
    """A field's prepaid season budget: funded once over Fiber, then spent on auto-scans and caretaker bonuses.

    Every balance change is one SQL update, so the API and the worker can move money in the same budget at once.
    A closed budget that still holds a balance is money owed back to the owner.
    """

    def __init__(self, session: Session):
        self.session = session

    def open_for(self, field_id: int) -> Budget | None:
        return self.session.scalars(select(Budget).where(Budget.field_id == field_id, Budget.status != "closed")).first()

    def owed(self, field_id: int) -> int:
        """Balance left on the field's closed budgets that has not gone back to the owner."""
        return self.session.scalar(
            select(func.coalesce(func.sum(Budget.balance_ngn), 0)).where(Budget.field_id == field_id, Budget.status == "closed")
        )

    def start(self, field_id: int, cap_ngn: int) -> Budget:
        """Opens a budget awaiting its funding payment, replacing an unfunded one."""
        current = self.open_for(field_id)

        if current and current.status == "active":
            raise ValueError("This field already has a season budget running")
        if current:
            current.status = "closed"
            current.closed_at = datetime.now(timezone.utc)
            self.session.flush()

        budget = Budget(field_id=field_id, cap_ngn=cap_ngn, status="awaiting_funding")
        self.session.add(budget)
        self.session.flush()
        return budget

    def fund(self, budget: Budget, amount_ngn: int, payment_id: int) -> None:
        budget.status = "active"
        self._adjust(budget, amount_ngn)
        self.session.add(BudgetEntry(budget_id=budget.id, kind="fund", amount_ngn=amount_ngn, payment_id=payment_id))

    def charge(self, budget: Budget, kind: str, amount_ngn: int, *, scan_id: int | None = None) -> None:
        """Takes money from an active budget; raises when the balance can't cover it."""
        balance = self.session.execute(
            update(Budget)
            .where(Budget.id == budget.id, Budget.status == "active", Budget.balance_ngn >= amount_ngn)
            .values(balance_ngn=Budget.balance_ngn - amount_ngn)
            .returning(Budget.balance_ngn)
        ).scalar()

        if balance is None:
            raise InsufficientBudget(f"Budget {budget.id} cannot cover ₦{amount_ngn}")

        set_committed_value(budget, "balance_ngn", balance)
        self.session.add(BudgetEntry(budget_id=budget.id, kind=kind, amount_ngn=-amount_ngn, scan_id=scan_id))

    def credit(self, budget: Budget, kind: str, amount_ngn: int, *, scan_id: int | None = None) -> None:
        """Puts money back when a charged scan, bonus or refund did not go through."""
        self._adjust(budget, amount_ngn)
        self.session.add(BudgetEntry(budget_id=budget.id, kind=kind, amount_ngn=amount_ngn, scan_id=scan_id))

    def refund_scan(self, scan_id: int) -> int:
        """Credits back what a scan was charged, once. Returns the amount credited."""
        entries = self.session.execute(
            select(BudgetEntry.budget_id, func.sum(BudgetEntry.amount_ngn))
            .where(BudgetEntry.scan_id == scan_id, BudgetEntry.kind == "scan")
            .group_by(BudgetEntry.budget_id)
        ).first()

        if entries is None or entries[1] >= 0:
            return 0

        budget = self.session.get(Budget, entries[0])
        self.credit(budget, "scan", -entries[1], scan_id=scan_id)

        return -entries[1]

    def withdraw(self, budget: Budget) -> int:
        """Takes out the whole balance under a row lock, for sending back to the owner. Returns the amount."""
        self.session.refresh(budget, with_for_update=True)
        remaining = budget.balance_ngn

        if remaining:
            self._adjust(budget, -remaining)
            self.session.add(BudgetEntry(budget_id=budget.id, kind="refund", amount_ngn=-remaining))

        return remaining

    def _adjust(self, budget: Budget, delta: int) -> None:
        balance = self.session.execute(
            update(Budget).where(Budget.id == budget.id).values(balance_ngn=Budget.balance_ngn + delta).returning(Budget.balance_ngn)
        ).scalar_one()

        set_committed_value(budget, "balance_ngn", balance)
