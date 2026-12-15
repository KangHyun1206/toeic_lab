"""Test session lifecycle: draft save, idempotent submit, manual re-grading, results."""
from __future__ import annotations

from typing import Any

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app import clock
from app.models import MeaningAnswer, StudyLog, StudySet, TestAnswer, TestSession, Word, WordSpelling
from app.services import progress
from app.services.grading import SCORES, grade, normalize_en, normalize_ko


class TestStateError(Exception):
    __test__ = False


def save_draft(db: Session, sess: TestSession, answers: dict[int, str | None], elapsed: int | None,
               current_index: int | None, mode: str | None) -> None:
    if sess.status != "in_progress":
        raise TestStateError("이미 제출되었거나 종료된 테스트입니다.")
    by_id = {a.id: a for a in sess.answers}
    for aid, text in answers.items():
        if aid in by_id:
            by_id[aid].user_answer = (text or "")[:500]
    if elapsed is not None:
        sess.elapsed_seconds = max(sess.elapsed_seconds, int(elapsed))
    if current_index is not None:
        sess.current_index = max(0, min(current_index, len(sess.answers) - 1))
    if mode in ("batch", "focus"):
        sess.mode = mode
    db.flush()


def _recompute_score(sess: TestSession) -> None:
    total = len(sess.answers)
    pts = sum(SCORES[a.verdict] for a in sess.answers if a.verdict)
    sess.score = round(pts / total * 100, 1) if total else 0.0


def submit(db: Session, sess: TestSession, answers: dict[int, str | None] | None, elapsed: int | None) -> bool:
    """Returns True if this call performed the submission, False if it was already submitted (no-op)."""
    if sess.status == "in_progress" and (answers or elapsed is not None):
        save_draft(db, sess, answers or {}, elapsed, None, None)
    res = db.execute(
        update(TestSession)
        .where(TestSession.id == sess.id, TestSession.status == "in_progress")
        .values(status="submitted", submitted_at=clock.now_utc(), submitted_date=clock.today())
        .execution_options(synchronize_session=False)
    )
    if res.rowcount == 0:
        db.refresh(sess)
        if sess.status == "submitted":
            return False
        raise TestStateError("포기한 테스트는 제출할 수 없습니다.")
    db.refresh(sess)
    for a in sess.answers:
        r = grade(a.direction, a.user_answer, a.expected)
        a.auto_verdict = a.verdict = r.verdict
        a.verdict_source = "auto"
        a.needs_review = r.needs_review
        a.note = r.note
    _recompute_score(sess)
    db.flush()
    for wid, d in {(a.word_id, a.direction) for a in sess.answers}:
        progress.replay_progress(db, wid, d)
    db.add(StudyLog(
        log_date=clock.today(), kind="test", word_count=len(sess.answers), duration_seconds=sess.elapsed_seconds,
        ref_id=sess.id, detail=sess.scope_label,
    ))
    db.flush()
    return True


def regrade_answer(db: Session, ans: TestAnswer, verdict: str, accept_answer: bool) -> dict[str, Any]:
    sess = ans.session
    if sess.status != "submitted":
        raise TestStateError("제출된 테스트만 채점을 수정할 수 있습니다.")
    if verdict not in SCORES:
        raise ValueError("잘못된 판정")
    ans.verdict = verdict
    ans.verdict_source = "manual" if verdict != ans.auto_verdict else "auto"
    ans.needs_review = False
    registered = None
    if accept_answer:
        registered = register_accepted_answer(db, ans)
    _recompute_score(sess)
    db.flush()
    progress.replay_progress(db, ans.word_id, ans.direction)
    return {"registered": registered}


def register_accepted_answer(db: Session, ans: TestAnswer) -> str | None:
    """Add the submitted answer as a future accepted answer (origin=user). Past snapshots are untouched."""
    text = (ans.user_answer or "").strip()
    if not text or text in ("?", "？"):
        raise ValueError("등록할 답안이 없습니다.")
    w = db.get(Word, ans.word_id)
    if ans.direction == "en_ko":
        if not w.meanings:
            raise ValueError("단어에 뜻이 없습니다.")
        norm = normalize_ko(text)
        for m in w.meanings:
            if any(normalize_ko(a.answer) == norm for a in m.answers):
                return None
        w.meanings[0].answers.append(MeaningAnswer(answer=text, origin="user"))
    else:
        norm = normalize_en(text)
        if norm == normalize_en(w.word) or any(normalize_en(s.spelling) == norm for s in w.spellings):
            return None
        w.spellings.append(WordSpelling(spelling=text, origin="user"))
    db.flush()
    return text


# ------------------------------------------------------------------ results
def _rate(answers: list[TestAnswer]) -> dict[str, Any]:
    n = len(answers)
    pts = sum(SCORES[a.verdict] for a in answers if a.verdict)
    return {"total": n, "correct": sum(a.verdict == "correct" for a in answers),
            "rate": round(pts / n * 100, 1) if n else None}


def recommendation(score: float, tested_words: int, scope_total: int, is_retest: bool, target: int) -> dict[str, Any]:
    partial = tested_words < scope_total
    if score < 70:
        code, text = "restudy", "정답률 70% 미만입니다. 출제 범위 전체를 목록으로 다시 학습한 뒤 재시험하세요."
    elif score < 90:
        code, text = "retest_wrong", "정답률 70~89%입니다. 틀린 어휘를 확인하고 오답 중심으로 재시험하세요."
    elif score < 100:
        code, text = "next_after_weak", "정답률 90% 이상입니다. 남은 취약 어휘만 확인하고 다음 범위로 넘어가세요."
    else:
        code, text = "next", "모두 맞혔습니다. 출제 범위와 숙련도를 확인한 뒤 다음 학습으로 넘어가세요."
    notes = []
    if partial:
        notes.append(f"범위 {scope_total}개 중 {tested_words}개만 출제되어 범위 전체를 숙달한 것으로 판정하지 않습니다.")
    if is_retest and score >= 90:
        notes.append("재시험 결과가 충분합니다. 같은 날 반복 시험보다 예정된 복습일에 다시 확인하는 것이 효과적입니다.")
    notes.append(f"목표 정답률 {target}% {'달성' if score >= target else '미달'}.")
    return {"code": code, "text": text, "notes": notes, "partial_coverage": partial}


def next_study_set(db: Session, sess: TestSession) -> dict[str, int] | None:
    sets = list(db.scalars(select(StudySet).order_by(StudySet.day, StudySet.set_index)))
    if not sets:
        return None
    scope = sess.config.get("scope", {})
    if scope.get("type") == "study_set":
        keys = [(s.day, s.set_index) for s in sets]
        cur = (scope.get("day"), scope.get("set_index"))
        if cur in keys and keys.index(cur) + 1 < len(keys):
            nd, ni = keys[keys.index(cur) + 1]
            return {"day": nd, "set_index": ni}
    if scope.get("type") == "day":
        later = [s for s in sets if s.day > scope.get("day", 0)]
        if later:
            return {"day": later[0].day, "set_index": later[0].set_index}
    statuses = progress.status_map(db)
    for s in sets:
        if any(not statuses.get(sw.word_id, {}).get("first_studied_date") for sw in s.words):
            return {"day": s.day, "set_index": s.set_index}
    return None


def session_result(db: Session, sess: TestSession, target_accuracy: int) -> dict[str, Any]:
    ans = sess.answers
    counts = {v: sum(a.verdict == v for a in ans) for v in SCORES}
    today = clock.today()
    statuses = progress.status_map(db, [a.word_id for a in ans])
    cats: dict[str, list[TestAnswer]] = {}
    for a in ans:
        cats.setdefault(a.category or "미분류", []).append(a)
    tested_words = len({a.word_id for a in ans})
    score = sess.score or 0.0
    return {
        "score": score,
        "accuracy": round(counts["correct"] / len(ans) * 100, 1) if ans else 0,
        "counts": counts,
        "elapsed_seconds": sess.elapsed_seconds,
        "by_direction": {d: _rate([a for a in ans if a.direction == d]) for d in ("en_ko", "ko_en")},
        "by_category": [{"category": c, **_rate(v)} for c, v in sorted(cats.items())],
        "needs_review_count": sum(a.needs_review for a in ans),
        "recommendation": recommendation(score, tested_words, sess.scope_total, sess.parent_id is not None, target_accuracy),
        "next_study_set": next_study_set(db, sess),
        "review_flags": {
            a.id: progress.is_review_target(statuses.get(a.word_id, progress.EMPTY_STATUS), today) for a in ans
        },
    }
