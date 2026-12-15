"""Programmatic Alembic upgrade (used at startup, by setup.ps1 and tests)."""
from functools import lru_cache

from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory

from app import config


def alembic_config() -> Config:
    cfg = Config(str(config.BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(config.BACKEND_DIR / "migrations"))
    cfg.set_main_option("sqlalchemy.url", config.db_url())
    cfg.attributes["configure_logger"] = False
    return cfg


def run_migrations() -> None:
    config.DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    command.upgrade(alembic_config(), "head")


@lru_cache
def known_revisions() -> set[str]:
    return {s.revision for s in ScriptDirectory.from_config(alembic_config()).walk_revisions()}


if __name__ == "__main__":
    run_migrations()
    print(f"migrated: {config.DB_PATH}")
