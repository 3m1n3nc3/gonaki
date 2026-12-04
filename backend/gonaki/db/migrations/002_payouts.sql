-- Outgoing payments are queued in the request's transaction and sent by the worker in their own.
ALTER TABLE payments DROP CONSTRAINT payments_status_check;
ALTER TABLE payments ADD CONSTRAINT payments_status_check
    CHECK (status IN ('queued', 'sending', 'pending', 'paid', 'failed', 'expired', 'cancelled', 'unknown'));

ALTER TABLE payments
    ADD COLUMN scan_id BIGINT REFERENCES scans(id) ON DELETE SET NULL,
    ADD COLUMN budget_id BIGINT REFERENCES budgets(id) ON DELETE SET NULL,
    ADD COLUMN refund_of BIGINT REFERENCES payments(id),
    ADD COLUMN checked_at TIMESTAMPTZ;

CREATE UNIQUE INDEX payments_bonus_once_idx ON payments (scan_id, user_id) WHERE purpose = 'bonus';
CREATE UNIQUE INDEX payments_refund_once_idx ON payments (refund_of) WHERE refund_of IS NOT NULL AND status <> 'failed';
DROP INDEX payments_pending_idx;
CREATE INDEX payments_unchecked_idx ON payments (checked_at NULLS FIRST, id) WHERE status = 'pending';
