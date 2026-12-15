from typing import Any

from app import clock
from app.models import TestAnswer, TestSession, Word
from app.services import progress
from app.services.review_scheduler import LEVEL_LABELS
from app.services.words import POS_KO


def status_out(s: dict[str, Any] | None) -> dict[str, Any]:
    s = s or progress.EMPTY_STATUS
    today = clock.today()
    return {
        **s,
        "level_label": LEVEL_LABELS[s["level"]],
        "review_target": progress.is_review_target(s, today),
        "categories": progress.categories_for(s, today),
    }


def word_brief(w: Word, status: dict[str, Any] | None) -> dict[str, Any]:
    return {
        "id": w.id,
        "number": w.number,
        "word": w.word,
        "phonetic": w.phonetic,
        "day": w.day,
        "category": w.category,
        "is_sample": w.is_sample,
        "archived": w.archived_at is not None,
        "memo": w.memo,
        "meanings": [
            {"pos": m.part_of_speech, "pos_ko": POS_KO.get(m.part_of_speech, m.part_of_speech), "meaning": m.meaning,
             "answers": [a.answer for a in m.answers]}
            for m in w.meanings
        ],
        "collocations": [{"phrase": c.phrase, "meaning": c.meaning} for c in w.collocations],
        "relations": [{"word": r.related_word, "type": r.relation_type, "note": r.note} for r in w.relations],
        "status": status_out(status),
    }


def word_full(w: Word, status: dict[str, Any] | None, history: list[TestAnswer]) -> dict[str, Any]:
    return {
        **word_brief(w, status),
        "spellings": [{"spelling": s.spelling, "origin": s.origin} for s in w.spellings],
        "examples": [{"sentence": e.sentence, "translation": e.translation} for e in w.examples],
        "source": w.source,
        "created_at": w.created_at,
        "updated_at": w.updated_at,
        "user_answers": [a.answer for m in w.meanings for a in m.answers if a.origin == "user"],
        "history": [
            {
                "session_id": a.session_id, "date": a.session.submitted_date, "direction": a.direction,
                "prompt": a.prompt, "user_answer": a.user_answer, "verdict": a.verdict,
                "verdict_source": a.verdict_source,
            }
            for a in history
        ],
    }


def answer_out(a: TestAnswer, reveal: bool) -> dict[str, Any]:
    d: dict[str, Any] = {
        "id": a.id, "position": a.position, "part": a.part, "direction": a.direction,
        "prompt": a.prompt, "prompt_detail": a.prompt_detail, "user_answer": a.user_answer,
        "category": a.category, "word_id": a.word_id,
    }
    if reveal:
        d.update({
            "expected": a.expected.get("answer_display"),
            "verdict": a.verdict, "auto_verdict": a.auto_verdict, "verdict_source": a.verdict_source,
            "needs_review": a.needs_review, "note": a.note,
        })
    return d


def session_brief(s: TestSession) -> dict[str, Any]:
    answered = sum(1 for a in s.answers if (a.user_answer or "").strip())
    return {
        "id": s.id, "status": s.status, "scope_label": s.scope_label, "mode": s.mode,
        "total_questions": s.total_questions, "answered": answered, "score": s.score,
        "created_at": s.created_at, "submitted_at": s.submitted_at, "submitted_date": s.submitted_date,
        "elapsed_seconds": s.elapsed_seconds, "parent_id": s.parent_id,
    }
