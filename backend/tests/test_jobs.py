from datetime import datetime, timedelta, timezone

from gonaki.db.models import Job
from gonaki.jobs import JobQueue


def test_failed_job_retries_until_attempts_run_out(session):
    queue = JobQueue(session)
    queue.enqueue("noop", {"n": 1}, dedupe_key="noop:1", max_attempts=2)
    queue.enqueue("noop", {"n": 1}, dedupe_key="noop:1", max_attempts=2)

    first = queue.claim()
    queue.fail(first, "boom")
    first.run_after = datetime.now(timezone.utc) - timedelta(seconds=1)
    session.flush()
    second = queue.claim()
    queue.fail(second, "boom again")

    assert session.query(Job).filter_by(dedupe_key="noop:1").count() == 1
    assert second.id == first.id and second.attempts == 2
    assert second.status == "failed"
