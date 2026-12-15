"""SQLite online backup / validated restore. Never copies the live DB file directly."""
from __future__ import annotations

import re
import shutil
import sqlite3
from datetime import datetime
from pathlib import Path

from app import config, database
from app.migrate import known_revisions, run_migrations

REQUIRED_TABLES = {"words", "word_meanings", "word_progress", "test_sessions", "test_answers", "settings", "alembic_version"}


class BackupError(Exception):
    pass


def _ts() -> str:
    return datetime.now().strftime("%Y%m%d-%H%M%S-%f")[:-3]


def create_backup(label: str = "manual") -> Path:
    config.BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    label = re.sub(r"[^a-z0-9-]", "", label.lower())[:20] or "manual"
    dst_path = config.BACKUP_DIR / f"toeic-{_ts()}-{label}.db"
    src = sqlite3.connect(config.DB_PATH)
    dst = sqlite3.connect(dst_path)
    try:
        with dst:
            src.backup(dst)  # consistent snapshot even while the app is running (WAL-safe)
    finally:
        dst.close()
        src.close()
    return dst_path


def list_backups() -> list[dict]:
    if not config.BACKUP_DIR.exists():
        return []
    out = []
    for p in sorted(config.BACKUP_DIR.glob("toeic-*.db"), reverse=True):
        st = p.stat()
        out.append({"name": p.name, "size": st.st_size, "created_at": datetime.fromtimestamp(st.st_mtime).isoformat()})
    return out


def validate_backup(path: Path) -> dict:
    try:
        con = sqlite3.connect(f"file:{path.as_posix()}?mode=ro", uri=True)
    except sqlite3.Error as e:
        raise BackupError(f"SQLite 파일을 열 수 없습니다: {e}") from e
    try:
        try:
            ok = con.execute("PRAGMA integrity_check").fetchone()[0]
        except sqlite3.DatabaseError as e:
            raise BackupError("유효한 SQLite 데이터베이스 파일이 아닙니다.") from e
        if ok != "ok":
            raise BackupError(f"무결성 검사 실패: {ok}")
        tables = {r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        missing = REQUIRED_TABLES - tables
        if missing:
            raise BackupError(f"TOEIC Lab 백업이 아닙니다 (누락 테이블: {', '.join(sorted(missing))})")
        rev = con.execute("SELECT version_num FROM alembic_version").fetchone()
        if not rev or rev[0] not in known_revisions():
            raise BackupError("알 수 없는 스키마 버전입니다. 더 새로운 버전의 프로그램에서 만든 백업일 수 있습니다.")
        words = con.execute("SELECT COUNT(*) FROM words").fetchone()[0]
        tests = con.execute("SELECT COUNT(*) FROM test_sessions").fetchone()[0]
        return {"words": words, "tests": tests, "revision": rev[0]}
    finally:
        con.close()


def restore_from(upload_path: Path) -> dict:
    info = validate_backup(upload_path)
    pre = create_backup("pre-restore")
    database.engine.dispose()
    src = sqlite3.connect(upload_path)
    dst = sqlite3.connect(config.DB_PATH)
    try:
        with dst:
            src.backup(dst)
    except sqlite3.Error as e:
        dst.close()
        src.close()
        # put the pre-restore snapshot back
        s2, d2 = sqlite3.connect(pre), sqlite3.connect(config.DB_PATH)
        with d2:
            s2.backup(d2)
        s2.close()
        d2.close()
        raise BackupError(f"복원 실패, 이전 데이터로 되돌렸습니다: {e}") from e
    finally:
        try:
            dst.close()
            src.close()
        except sqlite3.Error:
            pass
    database.reset_engine()
    run_migrations()
    return {**info, "pre_restore_backup": pre.name}


def backup_path(name: str) -> Path:
    if not re.fullmatch(r"toeic-[\w-]+\.db", name):
        raise BackupError("잘못된 백업 파일 이름")
    p = config.BACKUP_DIR / name
    if not p.exists():
        raise BackupError("백업 파일이 없습니다")
    return p


def save_upload(fileobj, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    with dest.open("wb") as f:
        shutil.copyfileobj(fileobj, f, length=1024 * 1024)
