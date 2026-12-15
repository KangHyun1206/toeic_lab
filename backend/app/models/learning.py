"""Learning history: study sets, progress, tests, logs, settings."""
from datetime import date, datetime
from typing import Any

from sqlalchemy import JSON, Boolean, Date, DateTime, Float, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.clock import now_utc
from app.database import Base


class StudySet(Base):
    __tablename__ = "study_sets"

    id: Mapped[int] = mapped_column(primary_key=True)
    day: Mapped[int] = mapped_column(Integer)
    set_index: Mapped[int] = mapped_column(Integer)
    title: Mapped[str] = mapped_column(String(100))
    word_count: Mapped[int] = mapped_column(Integer, default=0)

    words: Mapped[list["StudySetWord"]] = relationship(
        cascade="all, delete-orphan", order_by="StudySetWord.position"
    )
    __table_args__ = (UniqueConstraint("day", "set_index"),)


class StudySetWord(Base):
    __tablename__ = "study_set_words"

    study_set_id: Mapped[int] = mapped_column(ForeignKey("study_sets.id", ondelete="CASCADE"), primary_key=True)
    word_id: Mapped[int] = mapped_column(ForeignKey("words.id", ondelete="CASCADE"), primary_key=True, index=True)
    position: Mapped[int] = mapped_column(Integer)


class WordStudyState(Base):
    """Per-word study state, incl. the MANUAL review mark (separate from the algorithm)."""

    __tablename__ = "word_study_state"

    word_id: Mapped[int] = mapped_column(ForeignKey("words.id", ondelete="CASCADE"), primary_key=True)
    first_studied_date: Mapped[date | None] = mapped_column(Date)
    last_studied_at: Mapped[datetime | None] = mapped_column(DateTime)
    study_count: Mapped[int] = mapped_column(Integer, default=0)
    manual_review: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    manual_review_at: Mapped[datetime | None] = mapped_column(DateTime)


class WordProgress(Base):
    """Derived cache — rebuilt by review_scheduler.replay_progress()."""

    __tablename__ = "word_progress"

    id: Mapped[int] = mapped_column(primary_key=True)
    word_id: Mapped[int] = mapped_column(ForeignKey("words.id", ondelete="CASCADE"))
    direction: Mapped[str] = mapped_column(String(5))  # en_ko | ko_en
    level: Mapped[int] = mapped_column(Integer, default=0)
    stage: Mapped[int] = mapped_column(Integer, default=0)
    total_tests: Mapped[int] = mapped_column(Integer, default=0)
    correct_count: Mapped[int] = mapped_column(Integer, default=0)
    partial_count: Mapped[int] = mapped_column(Integer, default=0)
    wrong_count: Mapped[int] = mapped_column(Integer, default=0)
    dont_know_count: Mapped[int] = mapped_column(Integer, default=0)
    streak: Mapped[int] = mapped_column(Integer, default=0)
    last_result: Mapped[str | None] = mapped_column(String(10))
    last_tested_date: Mapped[date | None] = mapped_column(Date)
    last_wrong_date: Mapped[date | None] = mapped_column(Date)
    next_review_date: Mapped[date | None] = mapped_column(Date, index=True)
    mastered_at: Mapped[date | None] = mapped_column(Date)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=now_utc, onupdate=now_utc)

    __table_args__ = (UniqueConstraint("word_id", "direction"),)


class TestSession(Base):
    __tablename__ = "test_sessions"
    __test__ = False  # not a pytest class

    id: Mapped[int] = mapped_column(primary_key=True)
    status: Mapped[str] = mapped_column(String(15), default="in_progress")  # in_progress|submitted|abandoned
    config: Mapped[dict[str, Any]] = mapped_column(JSON)
    seed: Mapped[int] = mapped_column(Integer)
    mode: Mapped[str] = mapped_column(String(10), default="batch")  # batch | focus
    scope_label: Mapped[str] = mapped_column(String(200))
    scope_total: Mapped[int] = mapped_column(Integer, default=0)  # candidate words in scope
    parent_id: Mapped[int | None] = mapped_column(ForeignKey("test_sessions.id", ondelete="SET NULL"))
    time_limit_seconds: Mapped[int | None] = mapped_column(Integer)
    elapsed_seconds: Mapped[int] = mapped_column(Integer, default=0)
    current_index: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now_utc)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=now_utc, onupdate=now_utc)
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime)
    submitted_date: Mapped[date | None] = mapped_column(Date)
    score: Mapped[float | None] = mapped_column(Float)  # 0-100
    total_questions: Mapped[int] = mapped_column(Integer, default=0)

    answers: Mapped[list["TestAnswer"]] = relationship(
        cascade="all, delete-orphan", order_by="TestAnswer.position", back_populates="session"
    )
    __table_args__ = (Index("ix_test_sessions_status_submitted", "status", "submitted_at"),)


class TestAnswer(Base):
    __tablename__ = "test_answers"
    __test__ = False

    id: Mapped[int] = mapped_column(primary_key=True)
    session_id: Mapped[int] = mapped_column(ForeignKey("test_sessions.id", ondelete="CASCADE"), index=True)
    position: Mapped[int] = mapped_column(Integer)
    part: Mapped[str] = mapped_column(String(5))  # A | B
    word_id: Mapped[int] = mapped_column(ForeignKey("words.id"))
    direction: Mapped[str] = mapped_column(String(5))
    prompt: Mapped[str] = mapped_column(String(300))
    prompt_detail: Mapped[str | None] = mapped_column(String(300))  # pos / hint shown with prompt
    category: Mapped[str | None] = mapped_column(String(80))
    expected: Mapped[dict[str, Any]] = mapped_column(JSON)  # snapshot of answer key
    user_answer: Mapped[str | None] = mapped_column(Text)
    verdict: Mapped[str | None] = mapped_column(String(10))  # correct|partial|wrong|dont_know
    auto_verdict: Mapped[str | None] = mapped_column(String(10))
    verdict_source: Mapped[str | None] = mapped_column(String(10))  # auto | manual
    needs_review: Mapped[bool] = mapped_column(Boolean, default=False)
    note: Mapped[str | None] = mapped_column(String(300))

    session: Mapped[TestSession] = relationship(back_populates="answers")
    __table_args__ = (Index("ix_test_answers_word_direction", "word_id", "direction"),)


class StudyLog(Base):
    __tablename__ = "study_logs"

    id: Mapped[int] = mapped_column(primary_key=True)
    log_date: Mapped[date] = mapped_column(Date, index=True)
    kind: Mapped[str] = mapped_column(String(10))  # study | test
    word_count: Mapped[int] = mapped_column(Integer, default=0)
    new_word_count: Mapped[int] = mapped_column(Integer, default=0)
    duration_seconds: Mapped[int] = mapped_column(Integer, default=0)
    ref_id: Mapped[int | None] = mapped_column(Integer)
    detail: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now_utc)


class Setting(Base):
    __tablename__ = "settings"

    key: Mapped[str] = mapped_column(String(60), primary_key=True)
    value: Mapped[Any] = mapped_column(JSON)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=now_utc, onupdate=now_utc)
