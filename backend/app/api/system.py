"""Settings, backup/restore, health."""
import tempfile
from pathlib import Path

from fastapi import APIRouter, Depends, File, UploadFile
from fastapi.responses import FileResponse
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app import config
from app.api.common import AppError
from app.database import get_db
from app.services import backup, progress
from app.services.settings_service import get_settings, update_settings
from app.services.words import rebuild_study_sets

router = APIRouter(prefix="/api", tags=["system"])


@router.get("/health")
def health():
    return {"status": "ok", "app": "TOEIC Lab"}


@router.get("/settings")
def read_settings(db: Session = Depends(get_db)):
    return get_settings(db).model_dump()


@router.patch("/settings")
def patch_settings(patch: dict, db: Session = Depends(get_db)):
    try:
        old, new = update_settings(db, patch)
    except ValidationError as e:
        raise AppError(422, "VALIDATION_ERROR", e.errors()[0]["msg"].replace("Value error, ", ""),
                       [{"loc": list(map(str, x["loc"])), "msg": x["msg"]} for x in e.errors()]) from e
    if old.batch_size != new.batch_size:
        rebuild_study_sets(db, new.batch_size)
    if old.review_offsets != new.review_offsets:
        progress.replay_all(db)
    return new.model_dump()


@router.get("/backup")
def download_backup():
    p = backup.create_backup("manual")
    return FileResponse(p, filename=p.name, media_type="application/x-sqlite3")


@router.post("/backup")
def make_backup():
    p = backup.create_backup("manual")
    return {"name": p.name}


@router.get("/backups")
def backups():
    return {"items": backup.list_backups(), "dir": str(config.BACKUP_DIR)}


@router.get("/backups/{name}")
def download_named(name: str):
    try:
        p = backup.backup_path(name)
    except backup.BackupError as e:
        raise AppError(404, "NOT_FOUND", str(e)) from e
    return FileResponse(p, filename=p.name, media_type="application/x-sqlite3")


@router.post("/restore")
def restore(file: UploadFile = File(...)):
    tmpdir = Path(tempfile.mkdtemp(prefix="toeiclab-restore-"))
    tmp = tmpdir / "upload.db"
    try:
        backup.save_upload(file.file, tmp)
        if tmp.stat().st_size > 500 * 1024 * 1024:
            raise AppError(413, "FILE_TOO_LARGE", "백업 파일이 너무 큽니다.")
        try:
            info = backup.restore_from(tmp)
        except backup.BackupError as e:
            raise AppError(422, "INVALID_BACKUP", str(e)) from e
        return {"restored": True, **info}
    finally:
        tmp.unlink(missing_ok=True)
        try:
            tmpdir.rmdir()
        except OSError:
            pass
