import pytest

from app import create_app
from app.config import Config


@pytest.fixture()
def app():
    return create_app(Config(env="testing", cors_origins=("http://localhost:5173",)))


@pytest.fixture()
def client(app):
    return app.test_client()


def pytest_sessionfinish(session, exitstatus):
    """A release check must not turn missing fixtures/dependencies into a green skip."""
    import os
    if os.environ.get("PDL_REQUIRE_DB_TESTS") == "1":
        reporter = session.config.pluginmanager.get_plugin("terminalreporter")
        if reporter and reporter.stats.get("skipped") and exitstatus == 0:
            session.exitstatus = pytest.ExitCode.TESTS_FAILED
