from importlib import resources

from sqlalchemy import text
from sqlalchemy.engine import Engine

from gonaki.core.pests import DEFAULT_PEST_CALENDAR
from gonaki.db import get_engine


class Migrator:
    """Applies the numbered SQL files in gonaki/db/migrations once each, then seeds reference data."""

    def __init__(self, engine: Engine):
        self.engine = engine

    def run(self) -> list[str]:
        applied: list[str] = []

        with self.engine.begin() as conn:
            conn.execute(text("SELECT pg_advisory_xact_lock(727274)"))
            conn.execute(text(
                "CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())"
            ))
            done = set(conn.execute(text("SELECT name FROM schema_migrations")).scalars())

            for name, sql in self._files():
                if name in done:
                    continue
                conn.exec_driver_sql(sql)
                conn.execute(text("INSERT INTO schema_migrations (name) VALUES (:n)"), {"n": name})
                applied.append(name)

            self._seed_pest_calendar(conn)

        return applied

    @staticmethod
    def _files() -> list[tuple[str, str]]:
        folder = resources.files("gonaki.db") / "migrations"
        files = sorted((f.name, f.read_text()) for f in folder.iterdir() if f.name.endswith(".sql"))
        return files

    @staticmethod
    def _seed_pest_calendar(conn) -> None:
        if conn.execute(text("SELECT EXISTS (SELECT 1 FROM pest_calendar)")).scalar():
            return

        conn.execute(
            text(
                "INSERT INTO pest_calendar (crop, name, name_ha, kind, months, signs, checks) "
                "VALUES (:crop, :name, :name_ha, :kind, :months, :signs, :checks)"
            ),
            [{**p.__dict__, "months": list(p.months)} for p in DEFAULT_PEST_CALENDAR],
        )


def run() -> None:
    applied = Migrator(get_engine()).run()
    print("applied:", ", ".join(applied) if applied else "nothing new")
