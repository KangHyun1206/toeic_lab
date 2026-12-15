from typing import Any

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import clock
from app.api.common import AppError
from app.api.serializers import word_brief
from app.database import get_db
from app.models import StudyLog, StudySet, Word
from app.repositories.scope import Scope, label, resolve_word_ids
from app.services import progress
from app.services.settings_service import get_value, set_value
from app.services.words import load_options

router = APIRouter(prefix="/api", tags=["study"])


@router.get("/study-sets")
def study_sets(db: Session = Depends(get_db)):
    statuses = progress.status_map(db)
    out = []
    for s in db.scalars(select(StudySet).order_by(StudySet.day, StudySet.set_index)):
        studied = sum(1 for sw in s.words if statuses.get(sw.word_id, {}).get("first_studied_date"))
        out.append({
            "id": s.id, "day": s.day, "set_index": s.set_index, "title": s.title, "word_count": s.word_count,
            "studied_count": studied, "completed": studied == s.word_count and s.word_count > 0,
        })
    return {"items": out}


def _scope_from_query(
    type: str, day: int | None, set_index: int | None, category: str | None, start: int | None, end: int | None,
    ids: str | None,
) -> Scope:
    try:
        return Scope(
            type=type, day=day, set_index=set_index, category=category, start=start, end=end,
            word_ids=[int(x) for x in ids.split(",") if x.strip().isdigit()] if ids else None,
        )
    except ValidationError as e:
        raise AppError(422, "INVALID_SCOPE", e.errors()[0]["msg"].replace("Value error, ", "")) from e


@router.get("/study/words")
def study_words(
    type: str = Query("study_set"), day: int | None = None, set_index: int | None = None,
    category: str | None = None, start: int | None = None, end: int | None = None, ids: str | None = None,
    db: Session = Depends(get_db),
):
    scope = _scope_from_query(type, day, set_index, category, start, end, ids)
    word_ids = resolve_word_ids(db, scope)
    words = {w.id: w for w in db.scalars(select(Word).where(Word.id.in_(word_ids)).options(*load_options()))}
    statuses = progress.status_map(db, word_ids)
    return {
        "scope": scope.model_dump(exclude_none=True),
        "label": label(scope),
        "items": [word_brief(words[i], statuses.get(i)) for i in word_ids if i in words],
    }


class StudyComplete(BaseModel):
    word_ids: list[int] = Field(min_length=1, max_length=2000)
    duration_seconds: int = Field(0, ge=0, le=86400)
    scope_label: str | None = None


@router.post("/study/complete")
def study_complete(body: StudyComplete, db: Session = Depends(get_db)):
    ids = list(db.scalars(select(Word.id).where(Word.id.in_(body.word_ids), Word.archived_at.is_(None))))
    if not ids:
        raise AppError(422, "NO_WORDS", "학습 완료 처리할 단어가 없습니다.")
    new = progress.mark_studied(db, ids)
    db.add(StudyLog(log_date=clock.today(), kind="study", word_count=len(ids), new_word_count=new,
                    duration_seconds=body.duration_seconds, detail=body.scope_label))
    db.flush()
    return {"studied": len(ids), "new": new}


class Position(BaseModel):
    scope: dict[str, Any]
    label: str | None = None
    index: int = 0


@router.get("/study/position")
def get_position(db: Session = Depends(get_db)):
    return {"position": get_value(db, "study_position")}


@router.put("/study/position")
def put_position(body: Position, db: Session = Depends(get_db)):
    set_value(db, "study_position", {**body.model_dump(), "saved_at": clock.now_utc().isoformat()})
    return {"ok": True}
