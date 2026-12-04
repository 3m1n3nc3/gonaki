import logging
import signal
import time

from gonaki.config import Settings, get_settings
from gonaki.db import get_session_factory, session_scope
from gonaki.jobs import JobQueue
from gonaki.worker.handlers import JobHandlers

log = logging.getLogger("gonaki.worker")

SCHEDULED_KINDS = ("reconcile", "schedule_auto_scans", "outbreaks")


class Worker:
    """Runs queued jobs one at a time and queues the periodic ones on a timer."""

    def __init__(self, settings: Settings):
        self.settings = settings
        self.handlers = JobHandlers(settings)
        self.running = True
        self._last_schedule = 0.0

    def run(self) -> None:
        signal.signal(signal.SIGTERM, self._stop)
        signal.signal(signal.SIGINT, self._stop)
        log.info("worker started")

        while self.running:
            self._schedule_periodic()
            if not self.run_once():
                time.sleep(self.settings.worker_poll_seconds)

    def run_once(self) -> bool:
        """Claims and runs one job. Returns False when the queue was empty."""
        session = get_session_factory()()

        try:
            queue = JobQueue(session)
            job = queue.claim()
            if job is None:
                return False

            try:
                self.handlers.handle(session, job.kind, job.payload)
                queue.finish(job)
                session.commit()
                log.info("job %s %s done", job.id, job.kind)
            except Exception as exc:
                session.rollback()
                log.exception("job %s %s failed", job.id, job.kind)
                job = session.get(type(job), job.id)
                error = f"{type(exc).__name__}: {exc}"
                queue.fail(job, error)
                if job.status == "failed":
                    self.handlers.gave_up(session, job.kind, job.payload, error)
                session.commit()

            return True
        finally:
            session.close()

    def _schedule_periodic(self) -> None:
        if time.monotonic() - self._last_schedule < self.settings.scheduler_interval_seconds:
            return

        with session_scope() as session:
            queue = JobQueue(session)
            queue.release_stale()
            for kind in SCHEDULED_KINDS:
                queue.enqueue(kind, dedupe_key=f"periodic:{kind}", max_attempts=1)

        self._last_schedule = time.monotonic()

    def _stop(self, *_) -> None:
        log.info("stopping after the current job")
        self.running = False


def run() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    Worker(get_settings()).run()
