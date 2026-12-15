import json
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import Session

from app import clock, config
from app.api.common import AppError, not_found
from app.api.serializers import word_brief, word_full
from app.database import get_db
from app.models import (
    MeaningAnswer, StudyLog, TestAnswer, TestSession, Word, WordCollocation, WordMeaning, WordProgress, WordStudyState,
)
from app.services import progress, test_service
from app.services.grading import strip_accents
from app.services.settings_service import get_settings
from app.services.word_importer import ImportError_, WordIn, analyze, apply_import, parse
from app.services.words import apply_payload, load_options, rebuild_study_sets, word_key, word_to_payload

router = APIRouter(prefix="/api", tags=["words"])


def _rebuild(db: Session) -> None:
    rebuild_study_sets(db, get_settings(db).batch_size)


def _get_word(db: Session, word_id: int) -> Word:
    w = db.scalar(select(Word).where(Word.id == word_id).options(*load_options()))
    if not w:
        raise not_found("단어")
    return w


@router.get("/words/meta")
def words_meta(db: Session = Depends(get_db)):
    active = Word.archived_at.is_(None)
    days = list(db.scalars(select(Word.day).where(active, Word.day.is_not(None)).distinct().order_by(Word.day)))
    cats = list(db.scalars(select(Word.category).where(active, Word.category.is_not(None)).distinct().order_by(Word.category)))
    pos = list(db.scalars(select(WordMeaning.part_of_speech).distinct()))
    nums = db.execute(select(func.min(Word.number), func.max(Word.number), func.count(Word.id)).where(active)).one()
    sample = db.scalar(select(func.count(Word.id)).where(Word.is_sample.is_(True))) or 0
    return {"days": days, "categories": cats, "parts_of_speech": sorted(pos),
            "number_min": nums[0], "number_max": nums[1], "active_count": nums[2], "sample_count": sample}


@router.get("/words")
def list_words(
    q: str | None = None,
    field: Literal["all", "word", "meaning", "collocation"] = "all",
    pos: str | None = None,
    day: int | None = None,
    category: str | None = None,
    level: int | None = Query(None, ge=0, le=4),
    archived: Literal["active", "archived", "all"] = "active",
    review: bool = False,
    sort: Literal["number", "alpha", "wrong", "recent"] = "number",
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=500),
    db: Session = Depends(get_db),
):
    stmt = select(Word).options(*load_options())
    if archived == "active":
        stmt = stmt.where(Word.archived_at.is_(None))
    elif archived == "archived":
        stmt = stmt.where(Word.archived_at.is_not(None))
    if day is not None:
        stmt = stmt.where(Word.day == day)
    if category:
        stmt = stmt.where(Word.category == category)
    if pos:
        stmt = stmt.where(Word.meanings.any(WordMeaning.part_of_speech == pos))
    if q and q.strip():
        like = f"%{q.strip()}%"
        conds = []
        if field in ("all", "word"):
            conds.append(Word.word.ilike(like))
            conds.append(Word.word_key.ilike(f"%{strip_accents(q.strip().lower())}%"))
        if field in ("all", "meaning"):
            conds.append(Word.meanings.any(WordMeaning.meaning.like(like)))
            conds.append(Word.meanings.any(WordMeaning.answers.any(MeaningAnswer.answer.like(like))))
        if field in ("all", "collocation"):
            conds.append(Word.collocations.any(WordCollocation.phrase.ilike(like)))
            conds.append(Word.collocations.any(WordCollocation.meaning.like(like)))
        stmt = stmt.where(or_(*conds))
    words = list(db.scalars(stmt))
    statuses = progress.status_map(db, [w.id for w in words])
    items = [word_brief(w, statuses.get(w.id)) for w in words]
    if level is not None:
        items = [i for i in items if i["status"]["level"] == level]
    if review:
        items = [i for i in items if i["status"]["review_target"]]
    if sort == "alpha":
        items.sort(key=lambda i: i["word"].lower())
    elif sort == "wrong":
        items.sort(key=lambda i: (-i["status"]["wrong_count"], i["number"] or 10**9))
    elif sort == "recent":
        items.sort(key=lambda i: -i["id"])
    else:
        items.sort(key=lambda i: (i["number"] is None, i["number"] or 0, i["id"]))
    total = len(items)
    start = (page - 1) * page_size
    return {"items": items[start:start + page_size], "total": total, "page": page, "page_size": page_size}


@router.get("/words/duplicates")
def duplicates(db: Session = Depends(get_db)):
    """Exact dupes are prevented by word_key. Report *suspected* dupes: accent/space/hyphen-insensitive collisions."""
    groups: dict[str, list[Word]] = {}
    for w in db.scalars(select(Word).where(Word.archived_at.is_(None))):
        k = strip_accents(w.word_key).replace("-", "").replace(" ", "")
        groups.setdefault(k, []).append(w)
    out = [
        {"key": k, "words": [{"id": w.id, "word": w.word, "number": w.number, "day": w.day} for w in ws]}
        for k, ws in groups.items() if len(ws) > 1
    ]
    return {"groups": out}


@router.get("/words/{word_id}")
def get_word(word_id: int, db: Session = Depends(get_db)):
    w = _get_word(db, word_id)
    history = list(db.scalars(
        select(TestAnswer).join(TestSession).where(TestAnswer.word_id == w.id, TestSession.status == "submitted")
        .order_by(TestSession.submitted_at.desc(), TestAnswer.position)
    ))
    return word_full(w, progress.status_map(db, [w.id]).get(w.id), history)


class WordCreate(WordIn):
    memo: str | None = None


class WordPatch(BaseModel):
    memo: str | None = None
    data: dict | None = None  # partial standard-format fields merged over current


def _check_conflicts(db: Session, key: str, number: int | None, self_id: int | None = None) -> None:
    dup = db.scalar(select(Word).where(Word.word_key == key))
    if dup and dup.id != self_id:
        raise AppError(409, "DUPLICATE_WORD", f"이미 등록된 단어입니다: {dup.word}", {"existing_id": dup.id})
    if number is not None:
        own = db.scalar(select(Word).where(Word.number == number))
        if own and own.id != self_id:
            raise AppError(409, "DUPLICATE_NUMBER", f"번호 {number}는 이미 '{own.word}'가 사용 중입니다.",
                           {"existing_id": own.id})


@router.post("/words", status_code=201)
def create_word(body: WordCreate, db: Session = Depends(get_db)):
    data = body.model_dump()
    _check_conflicts(db, word_key(body.word), body.number)
    w = Word(word=body.word, word_key=word_key(body.word), memo=body.memo, is_sample=False)
    db.add(w)
    apply_payload(db, w, data)
    db.flush()
    _rebuild(db)
    return get_word(w.id, db)


@router.patch("/words/{word_id}")
def patch_word(word_id: int, body: WordPatch, db: Session = Depends(get_db)):
    w = _get_word(db, word_id)
    if "memo" in body.model_fields_set:
        w.memo = body.memo
    if body.data is not None:
        merged = {**word_to_payload(w), **body.data}
        for m in merged.get("meanings", []):
            m.pop("userAnswers", None)
        try:
            validated = WordIn.model_validate(merged).model_dump()
        except ValidationError as e:
            raise AppError(422, "VALIDATION_ERROR", "단어 데이터가 올바르지 않습니다.",
                           [{"loc": list(map(str, x["loc"])), "msg": x["msg"]} for x in e.errors()]) from e
        _check_conflicts(db, word_key(validated["word"]), validated["number"], w.id)
        apply_payload(db, w, validated)
        _rebuild(db)
    db.flush()
    return get_word(w.id, db)


@router.delete("/words/{word_id}")
def delete_word(word_id: int, permanent: bool = False, db: Session = Depends(get_db)):
    w = _get_word(db, word_id)
    if not permanent:
        w.archived_at = clock.now_utc()
        _rebuild(db)
        return {"archived": True, "id": w.id}
    used = db.scalar(select(func.count(TestAnswer.id)).where(TestAnswer.word_id == w.id))
    if used:
        raise AppError(409, "WORD_IN_USE", "시험 기록이 있는 단어는 영구 삭제할 수 없습니다. 보관 처리만 가능합니다.")
    db.execute(delete(WordProgress).where(WordProgress.word_id == w.id))
    db.execute(delete(WordStudyState).where(WordStudyState.word_id == w.id))
    db.delete(w)
    db.flush()
    _rebuild(db)
    return {"deleted": True, "id": word_id}


@router.post("/words/{word_id}/restore")
def restore_word(word_id: int, db: Session = Depends(get_db)):
    w = _get_word(db, word_id)
    w.archived_at = None
    _rebuild(db)
    return get_word(w.id, db)


class ReviewMark(BaseModel):
    marked: bool


@router.put("/words/{word_id}/review-mark")
def review_mark(word_id: int, body: ReviewMark, db: Session = Depends(get_db)):
    _get_word(db, word_id)
    st = progress.get_state(db, word_id, create=True)
    st.manual_review = body.marked
    st.manual_review_at = clock.now_utc() if body.marked else None
    db.flush()
    return {"id": word_id, "manual_review": st.manual_review}


# ------------------------------------------------------------------ import
class ImportBody(BaseModel):
    format: Literal["json", "csv", "markdown"]
    text: str = Field(max_length=10_000_000)
    on_duplicate: Literal["skip", "update"] = "skip"
    skip_invalid: bool = False
    source: str | None = None


def _parse_or_422(fmt: str, text: str):
    try:
        return parse(fmt, text)
    except ImportError_ as e:
        raise AppError(422, "IMPORT_PARSE_ERROR", str(e)) from e


@router.post("/words/import/preview")
def import_preview(body: ImportBody, db: Session = Depends(get_db)):
    items = _parse_or_422(body.format, body.text)
    report = analyze(db, items, body.source)
    report["items"] = report["items"][:2000]
    return report


@router.post("/words/import")
def import_commit(body: ImportBody, db: Session = Depends(get_db)):
    items = _parse_or_422(body.format, body.text)
    try:
        res = apply_import(db, items, body.on_duplicate, default_source=body.source, allow_invalid=body.skip_invalid)
    except ImportError_ as e:
        raise AppError(422, "IMPORT_INVALID", str(e)) from e
    _rebuild(db)
    return res


@router.post("/words/import/file/preview")
async def import_file_preview(file: UploadFile = File(...), db: Session = Depends(get_db)):
    fmt, text = await _read_upload(file)
    report = import_preview(ImportBody(format=fmt, text=text), db)
    return {**report, "format": fmt, "text": text}


async def _read_upload(file: UploadFile) -> tuple[str, str]:
    raw = await file.read(10_000_001)
    if len(raw) > 10_000_000:
        raise AppError(413, "FILE_TOO_LARGE", "파일이 너무 큽니다 (최대 10MB).")
    for enc in ("utf-8-sig", "cp949"):
        try:
            text = raw.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    else:
        raise AppError(422, "ENCODING_ERROR", "파일 인코딩을 읽을 수 없습니다 (UTF-8 권장).")
    name = (file.filename or "").lower()
    if name.endswith(".json"):
        fmt = "json"
    elif name.endswith(".csv"):
        fmt = "csv"
    elif name.endswith((".md", ".markdown", ".txt")):
        fmt = "markdown"
    else:
        raise AppError(422, "UNSUPPORTED_FILE", "JSON, CSV, Markdown(.md) 파일만 지원합니다.")
    return fmt, text


# ------------------------------------------------------------------ sample data
@router.post("/sample/load")
def load_sample(db: Session = Depends(get_db)):
    items = json.loads(config.SAMPLE_DATA_PATH.read_text(encoding="utf-8"))["words"]
    res = apply_import(db, items, "skip", default_source="예시 데이터 (기능 검증용)", is_sample=True)
    _rebuild(db)
    return res


@router.delete("/sample")
def delete_sample(db: Session = Depends(get_db)):
    """Removes sample words AND their learning records (user confirms in UI)."""
    ids = list(db.scalars(select(Word.id).where(Word.is_sample.is_(True))))
    if not ids:
        return {"deleted": 0}
    sess_ids = set(db.scalars(select(TestAnswer.session_id).where(TestAnswer.word_id.in_(ids))))
    db.execute(delete(TestAnswer).where(TestAnswer.word_id.in_(ids)))
    db.expire_all()
    for sid in sess_ids:
        s = db.get(TestSession, sid)
        if s and not s.answers:
            db.execute(delete(StudyLog).where(StudyLog.kind == "test", StudyLog.ref_id == sid))
            db.delete(s)
        elif s and s.status == "submitted":
            test_service._recompute_score(s)
    db.execute(delete(WordProgress).where(WordProgress.word_id.in_(ids)))
    db.execute(delete(WordStudyState).where(WordStudyState.word_id.in_(ids)))
    for w in db.scalars(select(Word).where(Word.id.in_(ids))):
        db.delete(w)
    db.flush()
    _rebuild(db)
    return {"deleted": len(ids)}


@router.post("/words/import/file")
async def import_file_commit(
    file: UploadFile = File(...), on_duplicate: str = Form("skip"), skip_invalid: bool = Form(False),
    db: Session = Depends(get_db),
):
    fmt, text = await _read_upload(file)
    if on_duplicate not in ("skip", "update"):
        raise AppError(422, "VALIDATION_ERROR", "on_duplicate 값 오류")
    return import_commit(ImportBody(format=fmt, text=text, on_duplicate=on_duplicate, skip_invalid=skip_invalid), db)
