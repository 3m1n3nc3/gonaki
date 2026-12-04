import json
from datetime import datetime, timedelta, timezone

from sqlalchemy import text
from sqlalchemy.orm import Session

from gonaki.db.models import Job


class JobQueue:
    """A Postgres-backed job queue. Workers claim jobs with SKIP LOCKED so several can run side by side."""

    STALE_AFTER = timedelta(minutes=15)

    def __init__(self, session: Session):
        self.session = session

    def enqueue(self, kind: str, payload: dict | None = None, *, dedupe_key: str | None = None,
                delay: timedelta | None = None, max_attempts: int = 3) -> None:
        """Adds a job; a job whose dedupe key is already queued or running is skipped."""
        run_after = datetime.now(timezone.utc) + (delay or timedelta())

        self.session.execute(
            text(
                "INSERT INTO jobs (kind, payload, dedupe_key, run_after, max_attempts) "
                "VALUES (:kind, CAST(:payload AS JSONB), :dedupe_key, :run_after, :max_attempts) "
                "ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL AND status IN ('queued', 'running') DO NOTHING"
            ),
            {"kind": kind, "payload": json.dumps(payload or {}), "dedupe_key": dedupe_key, "run_after": run_after,
             "max_attempts": max_attempts},
        )

    def claim(self) -> Job | None:
        """Takes the oldest ready job and marks it running, in its own committed transaction."""
        row = self.session.execute(
            text(
                "UPDATE jobs SET status = 'running', locked_at = now(), attempts = attempts + 1 "
                "WHERE id = (SELECT id FROM jobs WHERE status = 'queued' AND run_after <= now() "
                "ORDER BY run_after, id LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING id"
            )
        ).scalar()
        self.session.commit()

        return self.session.get(Job, row, populate_existing=True) if row else None

    def finish(self, job: Job) -> None:
        job.status = "done"
        job.finished_at = datetime.now(timezone.utc)
        job.last_error = None

    def fail(self, job: Job, error: str) -> None:
        """Retries with backoff until the job runs out of attempts."""
        job.last_error = error[:2000]

        if job.attempts >= job.max_attempts:
            job.status = "failed"
            job.finished_at = datetime.now(timezone.utc)
        else:
            job.status = "queued"
            job.run_after = datetime.now(timezone.utc) + timedelta(seconds=30 * 2 ** job.attempts)

    def release_stale(self) -> int:
        """Requeues jobs whose worker died mid-run, or fails them once they have used all their attempts."""
        result = self.session.execute(
            text(
                "UPDATE jobs SET locked_at = NULL, last_error = 'worker stopped mid-run', "
                "status = CASE WHEN attempts >= max_attempts THEN 'failed' ELSE 'queued' END, "
                "finished_at = CASE WHEN attempts >= max_attempts THEN now() END "
                "WHERE status = 'running' AND locked_at < :cutoff"
            ),
            {"cutoff": datetime.now(timezone.utc) - self.STALE_AFTER},
        )
        return result.rowcount or 0

