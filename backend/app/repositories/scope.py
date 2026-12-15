"""Resolve a test/study scope into word ids (active words only)."""
from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, model_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import clock
from app.models import StudySet, StudySetWord, TestAnswer, TestSession, Word
from app.services import progress

ScopeType = Literal[
    "study_set", "day", "category", "today", "all_studied", "review_due", "wrong", "weak", "range", "ids", "session",
]
VERDICTS = ("correct", "partial", "wrong", "dont_know")


class Scope(BaseModel):
    type: ScopeType
    day: int | None = None
    set_index: int | None = None
    category: str | None = None
    start: int | None = None
    end: int | None = None
    word_ids: list[int] | None = None
    session_id: int | None = None
    verdicts: list[str] | None = None  # for type=session

    @model_validator(mode="after")
    def _check(self) -> "Scope":
        need = {
            "study_set": ("day", "set_index"), "day": ("day",), "category": ("category",),
            "range": ("start", "end"), "ids": ("word_ids",), "session": ("session_id",),
        }.get(self.type, ())
        missing = [f for f in need if getattr(self, f) in (None, "", [])]
        if missing:
            raise ValueError(f"범위 '{self.type}'에 필요한 값이 없습니다: {', '.join(missing)}")
        if self.type == "range" and self.start > self.end:
            raise ValueError("번호 범위의 시작이 끝보다 큽니다")
        if self.verdicts and any(v not in VERDICTS for v in self.verdicts):
            raise ValueError("잘못된 판정 필터")
        return self


def label(scope: Scope) -> str:
    t = scope.type
    return {
        "study_set": f"DAY {scope.day} - 묶음 {scope.set_index}",
        "day": f"DAY {scope.day}",
        "category": f"주제: {scope.category}",
        "today": "오늘 학습한 어휘",
        "all_studied": "지금까지 학습한 전체 어휘",
        "review_due": "복습 예정 어휘",
        "wrong": "오답 어휘",
        "weak": "취약 어휘",
        "range": f"번호 {scope.start}~{scope.end}",
        "ids": f"선택한 어휘 {len(scope.word_ids or [])}개",
        "session": f"테스트 #{scope.session_id} " + (
            "전체 재시험" if not scope.verdicts else
            "+".join({"wrong": "오답", "dont_know": "모름", "partial": "부분 정답", "correct": "정답"}[v]
                     for v in scope.verdicts) + " 재시험"
        ),
    }[t]


def _active(db: Session, stmt) -> list[int]:
    return list(db.scalars(stmt.where(Word.archived_at.is_(None))))


def _ordered(db: Session, ids: set[int]) -> list[int]:
    if not ids:
        return []
    return list(db.scalars(
        select(Word.id).where(Word.id.in_(ids), Word.archived_at.is_(None))
        .order_by(Word.number.is_(None), Word.number, Word.id)
    ))


def resolve_word_ids(db: Session, scope: Scope) -> list[int]:
    """Ordered by learning number. (session scope -> use resolve_session_pairs)"""
    t = scope.type
    base = select(Word.id).order_by(Word.number.is_(None), Word.number, Word.id)
    if t == "study_set":
        ss = db.scalar(select(StudySet).where(StudySet.day == scope.day, StudySet.set_index == scope.set_index))
        if not ss:
            return []
        return _active(db, select(Word.id).join(StudySetWord, StudySetWord.word_id == Word.id)
                       .where(StudySetWord.study_set_id == ss.id).order_by(StudySetWord.position))
    if t == "day":
        return _active(db, base.where(Word.day == scope.day))
    if t == "category":
        return _active(db, base.where(Word.category == scope.category))
    if t == "range":
        return _active(db, base.where(Word.number >= scope.start, Word.number <= scope.end))
    if t == "ids":
        return _ordered(db, set(scope.word_ids or []))
    if t == "session":
        return _ordered(db, {wid for wid, _ in resolve_session_pairs(db, scope)})

    today = clock.today()
    statuses = progress.status_map(db)
    if t == "today":
        ids = {w for w, s in statuses.items() if s["first_studied_date"] == today}
    elif t == "all_studied":
        ids = {w for w, s in statuses.items() if s["first_studied_date"] or s["total_tests"]}
    elif t == "review_due":
        ids = {w for w, s in statuses.items() if "due" in progress.categories_for(s, today)}
    elif t == "wrong":
        ids = {
            w for w, s in statuses.items()
            if "recent_wrong" in progress.categories_for(s, today)
            or any(x and x["last_result"] in ("wrong", "dont_know", "partial") for x in (s["en_ko"], s["ko_en"]))
        }
    elif t == "weak":
        ids = {w for w, s in statuses.items() if s["level"] == 1 or s["wrong_count"] >= 2}
    else:  # pragma: no cover
        raise ValueError(t)
    return _ordered(db, ids)


def resolve_session_pairs(db: Session, scope: Scope) -> list[tuple[int, str]]:
    sess = db.get(TestSession, scope.session_id)
    if not sess or sess.status != "submitted":
        return []
    q = select(TestAnswer.word_id, TestAnswer.direction).where(TestAnswer.session_id == sess.id)
    if scope.verdicts:
        q = q.where(TestAnswer.verdict.in_(scope.verdicts))
    active = set(db.scalars(select(Word.id).where(Word.archived_at.is_(None))))
    return [(w, d) for w, d in db.execute(q.order_by(TestAnswer.position)).all() if w in active]


def describe(scope: Scope) -> dict[str, Any]:
    return {"label": label(scope), **scope.model_dump(exclude_none=True)}
