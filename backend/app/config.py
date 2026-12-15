"""Runtime configuration. Paths can be overridden with env vars (used by tests/E2E)."""
import os
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
ROOT_DIR = BACKEND_DIR.parent

DATA_DIR = Path(os.environ.get("TOEIC_LAB_DATA_DIR", ROOT_DIR / "data"))
DB_PATH = Path(os.environ.get("TOEIC_LAB_DB_PATH", DATA_DIR / "toeic.db"))
BACKUP_DIR = Path(os.environ.get("TOEIC_LAB_BACKUP_DIR", DATA_DIR / "backups"))
SAMPLE_DATA_PATH = ROOT_DIR / "data" / "vocabulary" / "sample" / "sample_words.json"
FRONTEND_DIST = ROOT_DIR / "frontend" / "dist"

PORT = int(os.environ.get("TOEIC_LAB_PORT", "8000"))

ALLOWED_HOSTS = ["127.0.0.1", "localhost", "testserver"]
ALLOWED_ORIGINS = [
    f"http://127.0.0.1:{PORT}",
    f"http://localhost:{PORT}",
    "http://127.0.0.1:5173",
    "http://localhost:5173",
]
CSRF_HEADER = "X-TOEIC-Lab"


def db_url() -> str:
    return f"sqlite:///{DB_PATH.as_posix()}"
