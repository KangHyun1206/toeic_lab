"""DB side of proficiency: replay submitted answers into word_progress, and per-word status summaries."""
from __future__ import annotations

from datetime import date, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import clock
from app.models import TestAnswer, TestSession, Word, WordProgress, WordStudyState
from app.services import review_scheduler as rs
from app.services.settings_service import get_settings

DIRECTIONS = ("en_ko", "ko_en")


def get_state(db: Session, word_id: int, create: bool = False) -> WordStudyState | None:
    st = db.get(WordStudyState, word_id)
    if st is None and create:
        st = WordStudyState(word_id=word_id, study_count=0, manual_review=False)
        db.add(st)
        db.flush()
    return st


def _events(db: Session, word_id: int, direction: str) -> list[tuple[date, str]]:
    rows = db.execute(
        select(TestSession.submitted_date, TestAnswer.verdict)
        .join(TestSession, TestSession.id == TestAnswer.session_id)
        .where(
            TestAnswer.word_id == word_id,
            TestAnswer.direction == direction,
            TestSession.status == "submitted",
            TestAnswer.verdict.is_not(None),
        )
        .order_by(TestSession.submitted_at, TestSession.id, TestAnswer.position)
    ).all()
    return [(d, v) for d, v in rows]


def replay_progress(db: Session, word_id: int, direction: str, offsets: list[int] | None = None) -> WordProgress | None:
    """Rebuild one word/direction progress row from scratch. The ONLY writer of word_progress."""
    offsets = offsets or get_settings(db).review_offsets
    events = _events(db, word_id, direction)
    st = get_state(db, word_id)
    starts = [d for d in [st.first_studied_date if st else None, events[0][0] if events else None] if d]
    row = db.scalar(select(WordProgress).where(WordProgress.word_id == word_id, WordProgress.direction == direction))
    if not starts:
        if row:
            db.delete(row)
        return None
    s = rs.replay(min(starts), events, offsets)
    if row is None:
        row = WordProgress(word_id=word_id, direction=direction)
        db.add(row)
    for f in ("stage", "next_review_date", "level", "total_tests", "correct_count", "partial_count", "wrong_count",
              "dont_know_count", "streak", "last_result", "last_tested_date", "last_wrong_date", "mastered_at"):
        setattr(row, f, getattr(s, f))
    db.flush()
    return row


def replay_word(db: Session, word_id: int, offsets: list[int] | None = None) -> None:
    for d in DIRECTIONS:
        replay_progress(db, word_id, d, offsets)


def replay_all(db: Session) -> None:
    offsets = get_settings(db).review_offsets
    ids = set(db.scalars(select(WordStudyState.word_id))) | set(db.scalars(select(TestAnswer.word_id)))
    for wid in ids:
        replay_word(db, wid, offsets)


def mark_studied(db: Session, word_ids: list[int], on: date | None = None) -> int:
    """Record study completion. Returns number of words studied for the first time."""
    on = on or clock.today()
    new = 0
    for wid in word_ids:
        st = get_state(db, wid, create=True)
        if st.first_studied_date is None:
            st.first_studied_date = on
            new += 1
        st.study_count += 1
        st.last_studied_at = clock.now_utc()
        replay_word(db, wid)
    db.flush()
    return new


# ------------------------------------------------------------------ summaries
def status_map(db: Session, word_ids: list[int] | None = None) -> dict[int, dict[str, Any]]:
    """word_id -> status summary used by every list view."""
    pq = select(WordProgress)
    sq = select(WordStudyState)
    if word_ids is not None:
        pq = pq.where(WordProgress.word_id.in_(word_ids))
        sq = sq.where(WordStudyState.word_id.in_(word_ids))
    out: dict[int, dict[str, Any]] = {}

    def base(wid: int) -> dict[str, Any]:
        return out.setdefault(wid, {
            "en_ko": None, "ko_en": None, "level": 0, "manual_review": False,
            "first_studied_date": None, "last_studied_at": None, "next_review_date": None,
        })

    for p in db.scalars(pq):
        base(p.word_id)[p.direction] = {
            "level": p.level, "stage": p.stage, "total_tests": p.total_tests, "correct_count": p.correct_count,
            "partial_count": p.partial_count, "wrong_count": p.wrong_count, "dont_know_count": p.dont_know_count,
            "streak": p.streak, "last_result": p.last_result, "last_tested_date": p.last_tested_date,
            "last_wrong_date": p.last_wrong_date, "next_review_date": p.next_review_date,
        }
    for s in db.scalars(sq):
        b = base(s.word_id)
        b["manual_review"] = s.manual_review
        b["first_studied_date"] = s.first_studied_date
        b["last_studied_at"] = s.last_studied_at
    for b in out.values():
        en, ko = b["en_ko"], b["ko_en"]
        b["level"] = rs.overall_level(en["level"] if en else 0, ko["level"] if ko else 0)
        dates = [x["next_review_date"] for x in (en, ko) if x and x["next_review_date"]]
        b["next_review_date"] = min(dates) if dates else None
        tot = lambda k: (en[k] if en else 0) + (ko[k] if ko else 0)  # noqa: E731
        b["total_tests"] = tot("total_tests")
        b["correct_count"] = tot("correct_count")
        b["wrong_count"] = tot("wrong_count") + tot("dont_know_count")
        b["partial_count"] = tot("partial_count")
        b["streak"] = min([x["streak"] for x in (en, ko) if x] or [0])
        last = [x for x in (en, ko) if x and x["last_tested_date"]]
        b["last_tested_date"] = max((x["last_tested_date"] for x in last), default=None)
        b["last_result"] = max(last, key=lambda x: x["last_tested_date"])["last_result"] if last else None
        wd = [x["last_wrong_date"] for x in (en, ko) if x and x["last_wrong_date"]]
        b["last_wrong_date"] = max(wd) if wd else None
    return out


EMPTY_STATUS = {
    "en_ko": None, "ko_en": None, "level": 0, "manual_review": False, "first_studied_date": None,
    "last_studied_at": None, "next_review_date": None, "total_tests": 0, "correct_count": 0, "wrong_count": 0,
    "partial_count": 0, "streak": 0, "last_tested_date": None, "last_result": None, "last_wrong_date": None,
}

REVIEW_CATEGORIES = {
    "due": "오늘 복습 예정",
    "overdue": "복습 기한 초과",
    "recent_wrong": "최근 오답",
    "repeated_wrong": "반복적으로 틀리는 어휘",
    "manual": "직접 표시한 어휘",
    "weak_en_ko": "영한 취약 어휘",
    "weak_ko_en": "한영 취약 어휘",
    "long_term": "장기 복습 대상",
}


def categories_for(s: dict[str, Any], today: date) -> list[str]:
    cats = []
    nrd = s["next_review_date"]
    if nrd and nrd <= today:
        cats.append("due")
    if nrd and nrd < today:
        cats.append("overdue")
    recent_bad = [
        x for x in (s["en_ko"], s["ko_en"])
        if x and x["last_tested_date"] and x["last_tested_date"] >= today - timedelta(days=7)
        and (x["last_result"] in ("wrong", "dont_know", "partial")
             or (x["last_wrong_date"] and x["last_wrong_date"] >= today - timedelta(days=7)))
    ]
    if recent_bad:
        cats.append("recent_wrong")
    if s["wrong_count"] >= 2:
        cats.append("repeated_wrong")
    if s["manual_review"]:
        cats.append("manual")
    if s["en_ko"] and s["en_ko"]["level"] == 1:
        cats.append("weak_en_ko")
    if s["ko_en"] and s["ko_en"]["level"] == 1:
        cats.append("weak_ko_en")
    stages = [x for x in (s["en_ko"], s["ko_en"]) if x]
    if stages and min(x["stage"] for x in stages) >= 3 and nrd and nrd <= today + timedelta(days=7):
        cats.append("long_term")
    return cats


def is_review_target(s: dict[str, Any], today: date) -> bool:
    return bool(set(categories_for(s, today)) & {"due", "recent_wrong", "manual", "weak_en_ko", "weak_ko_en"})


def is_weak(s: dict[str, Any]) -> bool:
    return s["level"] == 1


def review_word_ids(db: Session, category: str, today: date | None = None) -> list[int]:
    today = today or clock.today()
    active = set(db.scalars(select(Word.id).where(Word.archived_at.is_(None))))
    return [wid for wid, s in status_map(db).items() if wid in active and category in categories_for(s, today)]
