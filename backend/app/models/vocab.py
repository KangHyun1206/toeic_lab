"""Vocabulary data (what a word *is*). Learning history lives in learning.py."""
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.clock import now_utc
from app.database import Base


class Word(Base):
    __tablename__ = "words"

    id: Mapped[int] = mapped_column(primary_key=True)
    number: Mapped[int | None] = mapped_column(Integer, unique=True)
    word: Mapped[str] = mapped_column(String(120))
    word_key: Mapped[str] = mapped_column(String(120), unique=True)  # normalized, dedupe key
    phonetic: Mapped[str | None] = mapped_column(String(120))
    day: Mapped[int | None] = mapped_column(Integer)
    category: Mapped[str | None] = mapped_column(String(80))
    source: Mapped[str | None] = mapped_column(String(200))
    is_sample: Mapped[bool] = mapped_column(Boolean, default=False)
    memo: Mapped[str | None] = mapped_column(Text)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now_utc)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=now_utc, onupdate=now_utc)

    meanings: Mapped[list["WordMeaning"]] = relationship(
        back_populates="word", cascade="all, delete-orphan", order_by="WordMeaning.position"
    )
    spellings: Mapped[list["WordSpelling"]] = relationship(cascade="all, delete-orphan")
    collocations: Mapped[list["WordCollocation"]] = relationship(
        cascade="all, delete-orphan", order_by="WordCollocation.position"
    )
    relations: Mapped[list["WordRelation"]] = relationship(cascade="all, delete-orphan")
    examples: Mapped[list["WordExample"]] = relationship(
        cascade="all, delete-orphan", order_by="WordExample.position"
    )

    __table_args__ = (
        Index("ix_words_day_number", "day", "number"),
        Index("ix_words_category", "category"),
    )


class WordMeaning(Base):
    __tablename__ = "word_meanings"

    id: Mapped[int] = mapped_column(primary_key=True)
    word_id: Mapped[int] = mapped_column(ForeignKey("words.id", ondelete="CASCADE"), index=True)
    position: Mapped[int] = mapped_column(Integer, default=0)
    part_of_speech: Mapped[str] = mapped_column(String(30))
    meaning: Mapped[str] = mapped_column(String(300))

    word: Mapped[Word] = relationship(back_populates="meanings")
    answers: Mapped[list["MeaningAnswer"]] = relationship(cascade="all, delete-orphan")


class MeaningAnswer(Base):
    __tablename__ = "meaning_answers"

    id: Mapped[int] = mapped_column(primary_key=True)
    meaning_id: Mapped[int] = mapped_column(ForeignKey("word_meanings.id", ondelete="CASCADE"), index=True)
    answer: Mapped[str] = mapped_column(String(200))
    origin: Mapped[str] = mapped_column(String(10), default="import")  # import | user

    __table_args__ = (UniqueConstraint("meaning_id", "answer"),)


class WordSpelling(Base):
    __tablename__ = "word_spellings"

    id: Mapped[int] = mapped_column(primary_key=True)
    word_id: Mapped[int] = mapped_column(ForeignKey("words.id", ondelete="CASCADE"), index=True)
    spelling: Mapped[str] = mapped_column(String(120))
    origin: Mapped[str] = mapped_column(String(10), default="import")

    __table_args__ = (UniqueConstraint("word_id", "spelling"),)


class WordCollocation(Base):
    __tablename__ = "word_collocations"

    id: Mapped[int] = mapped_column(primary_key=True)
    word_id: Mapped[int] = mapped_column(ForeignKey("words.id", ondelete="CASCADE"), index=True)
    position: Mapped[int] = mapped_column(Integer, default=0)
    phrase: Mapped[str] = mapped_column(String(200))
    meaning: Mapped[str | None] = mapped_column(String(300))


class WordRelation(Base):
    __tablename__ = "word_relations"

    id: Mapped[int] = mapped_column(primary_key=True)
    word_id: Mapped[int] = mapped_column(ForeignKey("words.id", ondelete="CASCADE"), index=True)
    related_word: Mapped[str] = mapped_column(String(120))
    relation_type: Mapped[str] = mapped_column(String(20))  # derivative | synonym | antonym | confusable
    note: Mapped[str | None] = mapped_column(String(300))


class WordExample(Base):
    __tablename__ = "word_examples"

    id: Mapped[int] = mapped_column(primary_key=True)
    word_id: Mapped[int] = mapped_column(ForeignKey("words.id", ondelete="CASCADE"), index=True)
    position: Mapped[int] = mapped_column(Integer, default=0)
    sentence: Mapped[str] = mapped_column(Text)
    translation: Mapped[str | None] = mapped_column(Text)
