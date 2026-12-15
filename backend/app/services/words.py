"""Word helpers shared by importer, API and test generator."""
from __future__ import annotations

import re
import unicodedata
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models import (
    MeaningAnswer, StudySet, StudySetWord, Word, WordCollocation, WordExample, WordMeaning, WordRelation,
    WordSpelling,
)

POS_CANON = {
    "noun": "noun", "n": "noun", "명": "noun", "명사": "noun",
    "verb": "verb", "v": "verb", "동": "verb", "동사": "verb", "vt": "verb", "vi": "verb",
    "adjective": "adjective", "adj": "adjective", "a": "adjective", "형": "adjective", "형용사": "adjective",
    "adverb": "adverb", "adv": "adverb", "부": "adverb", "부사": "adverb",
    "preposition": "preposition", "prep": "preposition", "전": "preposition", "전치사": "preposition",
    "conjunction": "conjunction", "conj": "conjunction", "접": "conjunction", "접속사": "conjunction",
    "pronoun": "pronoun", "pron": "pronoun", "대": "pronoun", "대명사": "pronoun",
    "phrase": "phrase", "phr": "phrase", "구": "phrase", "숙어": "phrase", "idiom": "phrase",
    "other": "other", "기타": "other",
}
POS_KO = {
    "noun": "명", "verb": "동", "adjective": "형", "adverb": "부", "preposition": "전",
    "conjunction": "접", "pronoun": "대", "phrase": "구", "other": "기타",
}
RELATION_TYPES = {"derivative", "synonym", "antonym", "confusable"}


def canon_pos(raw: str | None) -> str | None:
    if not raw:
        return None
    k = raw.strip().lower().rstrip(".")
    return POS_CANON.get(k)


def word_key(word: str) -> str:
    """Dedupe key: case/whitespace-insensitive, accents KEPT (résumé ≠ resume)."""
    s = unicodedata.normalize("NFC", unicodedata.normalize("NFKC", word)).strip().lower()
    return re.sub(r"\s+", " ", s)


def load_options():
    return (
        selectinload(Word.meanings).selectinload(WordMeaning.answers),
        selectinload(Word.spellings),
        selectinload(Word.collocations),
        selectinload(Word.relations),
        selectinload(Word.examples),
    )


def word_to_payload(w: Word) -> dict[str, Any]:
    """Word -> standard import JSON shape (also the API 'data' shape)."""
    return {
        "number": w.number,
        "word": w.word,
        "phonetic": w.phonetic,
        "day": w.day,
        "category": w.category,
        "meanings": [
            {
                "partOfSpeech": m.part_of_speech,
                "meaning": m.meaning,
                "acceptedAnswers": [a.answer for a in m.answers if a.origin == "import"],
                "userAnswers": [a.answer for a in m.answers if a.origin == "user"],
            }
            for m in w.meanings
        ],
        "acceptedSpellings": [s.spelling for s in w.spellings],
        "collocations": [{"phrase": c.phrase, "meaning": c.meaning} for c in w.collocations],
        "relatedWords": [{"word": r.related_word, "type": r.relation_type, "note": r.note} for r in w.relations],
        "examples": [{"sentence": e.sentence, "translation": e.translation} for e in w.examples],
        "source": w.source,
    }


def apply_payload(db: Session, w: Word, data: dict[str, Any]) -> None:
    """Overwrite vocabulary fields of `w` from a validated payload. Learning history untouched.
    User-added accepted answers (origin=user) are preserved."""
    user_answers: dict[tuple[str, str], list[str]] = {}
    for m in w.meanings:
        ua = [a.answer for a in m.answers if a.origin == "user"]
        if ua:
            user_answers.setdefault((m.part_of_speech, m.meaning), []).extend(ua)
    user_spellings = [s.spelling for s in w.spellings if s.origin == "user"]

    w.word = data["word"].strip()
    w.word_key = word_key(w.word)
    w.number = data.get("number")
    w.phonetic = data.get("phonetic")
    w.day = data.get("day")
    w.category = data.get("category")
    w.source = data.get("source")
    if "isSample" in data:
        w.is_sample = bool(data["isSample"])

    w.meanings.clear()
    w.spellings.clear()
    w.collocations.clear()
    w.relations.clear()
    w.examples.clear()
    db.flush()

    leftover_user = [a for v in user_answers.values() for a in v]
    for i, m in enumerate(data["meanings"]):
        wm = WordMeaning(position=i, part_of_speech=m["partOfSpeech"], meaning=m["meaning"].strip())
        answers = list(dict.fromkeys(a.strip() for a in m.get("acceptedAnswers", []) if a and a.strip()))
        wm.answers = [MeaningAnswer(answer=a, origin="import") for a in answers]
        for ua in user_answers.pop((wm.part_of_speech, wm.meaning), []):
            if ua not in answers:
                wm.answers.append(MeaningAnswer(answer=ua, origin="user"))
                leftover_user.remove(ua)
        w.meanings.append(wm)
    # user answers whose meaning text changed: keep them on the first meaning
    if leftover_user and w.meanings:
        existing = {a.answer for a in w.meanings[0].answers}
        for ua in dict.fromkeys(leftover_user):
            if ua not in existing:
                w.meanings[0].answers.append(MeaningAnswer(answer=ua, origin="user"))

    spell = list(dict.fromkeys(s.strip() for s in data.get("acceptedSpellings", []) if s and s.strip()))
    w.spellings = [WordSpelling(spelling=s, origin="import") for s in spell]
    for s in user_spellings:
        if s not in spell:
            w.spellings.append(WordSpelling(spelling=s, origin="user"))
    w.collocations = [
        WordCollocation(position=i, phrase=c["phrase"].strip(), meaning=c.get("meaning"))
        for i, c in enumerate(data.get("collocations", []))
    ]
    w.relations = [
        WordRelation(related_word=r["word"].strip(), relation_type=r["type"], note=r.get("note"))
        for r in data.get("relatedWords", [])
    ]
    w.examples = [
        WordExample(position=i, sentence=e["sentence"].strip(), translation=e.get("translation"))
        for i, e in enumerate(data.get("examples", []))
    ]


def rebuild_study_sets(db: Session, batch_size: int) -> None:
    """Study sets are derived: words grouped by DAY, ordered by number, chunked by batch size."""
    db.query(StudySetWord).delete()
    db.query(StudySet).delete()
    db.flush()
    rows = db.execute(
        select(Word.id, Word.day)
        .where(Word.archived_at.is_(None), Word.day.is_not(None))
        .order_by(Word.day, Word.number.is_(None), Word.number, Word.id)
    ).all()
    by_day: dict[int, list[int]] = {}
    for wid, day in rows:
        by_day.setdefault(day, []).append(wid)
    for day, ids in by_day.items():
        for idx in range(0, len(ids), batch_size):
            chunk = ids[idx: idx + batch_size]
            n = idx // batch_size + 1
            ss = StudySet(day=day, set_index=n, title=f"DAY {day} - {n}", word_count=len(chunk))
            ss.words = [StudySetWord(word_id=wid, position=p) for p, wid in enumerate(chunk)]
            db.add(ss)
    db.flush()
