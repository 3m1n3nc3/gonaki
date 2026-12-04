import os

import pytest

from gonaki.db import get_engine, get_session_factory
from gonaki.db.migrate import Migrator


@pytest.fixture(scope="session")
def migrated():
    if not os.environ.get("DATABASE_URL"):
        pytest.skip("DATABASE_URL is not set")
    Migrator(get_engine()).run()


@pytest.fixture
def session(migrated):
    """A session whose work is rolled back after the test."""
    connection = get_engine().connect()
    transaction = connection.begin()
    session = get_session_factory()(bind=connection, join_transaction_mode="create_savepoint")

    yield session

    session.close()
    transaction.rollback()
    connection.close()
