from typing import Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.api.common import AppError, not_found
from app.api.serializers import answer_out, session_brief
from app.database import get_db
from app.models import TestAnswer, TestSession
from app.services import test_service
from app.services.settings_service import get_settings
from app.services.test_generator import NotEnoughWords, TestConfig, create_test

router = APIRouter(prefix="/api", tags=["tests"])


def _get(db: Session, test_id: int) -> TestSession:
    s = db.scalar(select(TestSession).where(TestSession.id == test_id).options(selectinload(TestSession.answers)))
    if not s:
        raise not_found("테스트")
    return s


def _out(db: Session, s: TestSession) -> dict:
    reveal = s.status == "submitted"
    d = {
        **session_brief(s),
        "config": s.config,
        "scope_total": s.scope_total,
        "time_limit_seconds": s.time_limit_seconds,
        "current_index": s.current_index,
        "questions": [answer_out(a, reveal) for a in s.answers],
    }
    if reveal:
        d["result"] = test_service.session_result(db, s, get_settings(db).target_accuracy)
    return d


class CreateTest(BaseModel):
    config: TestConfig | None = None
    from_session_id: int | None = None  # 'same scope, new questions'


@router.post("/tests", status_code=201)
def create(body: CreateTest, db: Session = Depends(get_db)):
    parent_id = None
    if body.from_session_id is not None:
        parent = _get(db, body.from_session_id)
        cfg = TestConfig.model_validate(parent.config)
        parent_id = parent.id
    elif body.config is not None:
        cfg = body.config
        if cfg.scope.type == "session":
            parent_id = cfg.scope.session_id
    else:
        raise AppError(422, "VALIDATION_ERROR", "config 또는 from_session_id가 필요합니다.")
    try:
        s = create_test(db, cfg, parent_id=parent_id)
    except NotEnoughWords as e:
        msg = "출제 가능한 어휘가 없습니다." if e.available == 0 else (
            f"선택한 범위에서 출제 가능한 어휘는 {e.available}개입니다. 문항 수를 {e.available}개 이하로 조정하세요.")
        raise AppError(422, "NOT_ENOUGH_WORDS", msg, {"available": e.available, "requested": e.requested}) from e
    return _out(db, _get(db, s.id))


@router.get("/tests")
def list_tests(status: Literal["in_progress", "submitted", "all"] = "all", limit: int = Query(50, le=500),
               db: Session = Depends(get_db)):
    q = select(TestSession).options(selectinload(TestSession.answers)).order_by(TestSession.id.desc()).limit(limit)
    if status != "all":
        q = q.where(TestSession.status == status)
    else:
        q = q.where(TestSession.status != "abandoned")
    return {"items": [session_brief(s) for s in db.scalars(q)]}


@router.get("/tests/{test_id}")
def get_test(test_id: int, db: Session = Depends(get_db)):
    return _out(db, _get(db, test_id))


class Draft(BaseModel):
    answers: dict[int, str | None] = {}
    elapsed_seconds: int | None = Field(None, ge=0)
    current_index: int | None = None
    mode: Literal["batch", "focus"] | None = None


@router.patch("/tests/{test_id}/draft")
def save_draft(test_id: int, body: Draft, db: Session = Depends(get_db)):
    s = _get(db, test_id)
    try:
        test_service.save_draft(db, s, body.answers, body.elapsed_seconds, body.current_index, body.mode)
    except test_service.TestStateError as e:
        raise AppError(409, "TEST_NOT_IN_PROGRESS", str(e)) from e
    return {"ok": True, "saved_answers": len(body.answers)}


class Submit(BaseModel):
    answers: dict[int, str | None] = {}
    elapsed_seconds: int | None = Field(None, ge=0)


@router.post("/tests/{test_id}/submit")
def submit(test_id: int, body: Submit, db: Session = Depends(get_db)):
    s = _get(db, test_id)
    try:
        applied = test_service.submit(db, s, body.answers, body.elapsed_seconds)
    except test_service.TestStateError as e:
        raise AppError(409, "TEST_NOT_IN_PROGRESS", str(e)) from e
    return {**_out(db, _get(db, test_id)), "already_submitted": not applied}


@router.post("/tests/{test_id}/abandon")
def abandon(test_id: int, db: Session = Depends(get_db)):
    s = _get(db, test_id)
    if s.status != "in_progress":
        raise AppError(409, "TEST_NOT_IN_PROGRESS", "진행 중인 테스트가 아닙니다.")
    s.status = "abandoned"
    return {"ok": True}


class Regrade(BaseModel):
    verdict: Literal["correct", "partial", "wrong", "dont_know"]
    accept_answer: bool = False


@router.patch("/test-answers/{answer_id}")
def regrade(answer_id: int, body: Regrade, db: Session = Depends(get_db)):
    a = db.get(TestAnswer, answer_id)
    if not a:
        raise not_found("문항")
    try:
        res = test_service.regrade_answer(db, a, body.verdict, body.accept_answer)
    except test_service.TestStateError as e:
        raise AppError(409, "TEST_NOT_SUBMITTED", str(e)) from e
    except ValueError as e:
        raise AppError(422, "VALIDATION_ERROR", str(e)) from e
    return {**_out(db, _get(db, a.session_id)), **res}
