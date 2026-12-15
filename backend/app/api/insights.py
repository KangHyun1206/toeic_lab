"""Dashboard, review center and statistics — all computed from real DB records."""
from collections import defaultdict
from datetime import date, timedelta

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import clock
from app.api.common import AppError
from app.api.serializers import session_brief, word_brief
from app.database import get_db
from app.models import StudyLog, StudySet, TestAnswer, TestSession, Word
from app.services import progress
from app.services.grading import SCORES
from app.services.settings_service import get_settings, get_value
from app.services.words import load_options

router = APIRouter(prefix="/api", tags=["insights"])


def _streak(dates: set[date], today: date) -> int:
    d = today if today in dates else today - timedelta(days=1)
    n = 0
    while d in dates:
        n += 1
        d -= timedelta(days=1)
    return n


def _longest_streak(dates: set[date]) -> int:
    best = cur = 0
    prev = None
    for d in sorted(dates):
        cur = cur + 1 if prev and d - prev == timedelta(days=1) else 1
        best = max(best, cur)
        prev = d
    return best


def _active_ids(db: Session) -> set[int]:
    return set(db.scalars(select(Word.id).where(Word.archived_at.is_(None))))


# ------------------------------------------------------------------ dashboard
@router.get("/dashboard")
def dashboard(db: Session = Depends(get_db)):
    today = clock.today()
    st = get_settings(db)
    active = _active_ids(db)
    statuses = {k: v for k, v in progress.status_map(db).items() if k in active}
    studied = [s for s in statuses.values() if s["first_studied_date"] or s["total_tests"]]
    today_new = sum(1 for s in statuses.values() if s["first_studied_date"] == today)
    due = [w for w, s in statuses.items() if "due" in progress.categories_for(s, today)]
    focus = [w for w, s in statuses.items() if s["level"] == 1 or s["wrong_count"] >= 2]

    sets = list(db.scalars(select(StudySet).order_by(StudySet.day, StudySet.set_index)))
    set_rows = []
    for s in sets:
        n = sum(1 for sw in s.words if statuses.get(sw.word_id, {}).get("first_studied_date"))
        set_rows.append({"day": s.day, "set_index": s.set_index, "title": s.title, "word_count": s.word_count,
                         "studied_count": n, "completed": n == s.word_count})
    next_set = next((r for r in set_rows if not r["completed"]), None)
    current_day = next_set["day"] if next_set else (set_rows[-1]["day"] if set_rows else None)
    today_sets = [r for r in set_rows if r["day"] == current_day]

    recent_tests = list(db.scalars(
        select(TestSession).where(TestSession.status == "submitted").order_by(TestSession.submitted_at.desc()).limit(5)
    ))
    in_progress = list(db.scalars(
        select(TestSession).where(TestSession.status == "in_progress").order_by(TestSession.id.desc()).limit(5)
    ))
    log_dates = set(db.scalars(select(StudyLog.log_date).distinct()))
    logs = list(db.scalars(select(StudyLog).order_by(StudyLog.created_at.desc()).limit(8)))
    return {
        "today": today,
        "current_day": current_day,
        "daily_goal": st.daily_new_words,
        "today_new": today_new,
        "target_words": st.target_words,
        "studied_words": len(studied),
        "registered_words": len(active),
        "sample_words": db.scalar(select(func.count(Word.id)).where(Word.is_sample.is_(True), Word.archived_at.is_(None))),
        "due_count": len(due),
        "focus_count": len(focus),
        "recent_accuracy": recent_tests[0].score if recent_tests else None,
        "recent_avg": round(sum(t.score or 0 for t in recent_tests) / len(recent_tests), 1) if recent_tests else None,
        "streak": _streak(log_dates, today),
        "recent_logs": [
            {"date": l.log_date, "kind": l.kind, "word_count": l.word_count, "new_word_count": l.new_word_count,
             "duration_seconds": l.duration_seconds, "detail": l.detail, "ref_id": l.ref_id}
            for l in logs
        ],
        "recent_tests": [session_brief(t) for t in recent_tests],
        "in_progress_tests": [session_brief(t) for t in in_progress],
        "today_sets": today_sets,
        "next_set": next_set,
        "position": get_value(db, "study_position"),
    }


# ------------------------------------------------------------------ reviews
def _review_list(db: Session, category: str | None) -> dict:
    today = clock.today()
    active = _active_ids(db)
    statuses = progress.status_map(db)
    counts = {c: 0 for c in progress.REVIEW_CATEGORIES}
    picked = []
    for wid, s in statuses.items():
        if wid not in active:
            continue
        cats = progress.categories_for(s, today)
        for c in cats:
            counts[c] += 1
        if category is None or category in cats:
            if cats:
                picked.append(wid)
    words = {w.id: w for w in db.scalars(select(Word).where(Word.id.in_(picked)).options(*load_options()))}
    wrong_hist: dict[int, list] = defaultdict(list)
    for a, d in db.execute(
        select(TestAnswer, TestSession.submitted_date).join(TestSession)
        .where(TestAnswer.word_id.in_(picked), TestSession.status == "submitted",
               TestAnswer.verdict.in_(["wrong", "dont_know", "partial"]))
        .order_by(TestSession.submitted_at.desc())
    ):
        if len(wrong_hist[a.word_id]) < 5:
            wrong_hist[a.word_id].append({"date": d, "direction": a.direction, "user_answer": a.user_answer,
                                          "verdict": a.verdict, "session_id": a.session_id})
    items = [{**word_brief(words[w], statuses[w]), "wrong_history": wrong_hist.get(w, [])} for w in picked if w in words]
    items.sort(key=lambda i: (i["status"]["next_review_date"] or date.max, -i["status"]["wrong_count"],
                              i["number"] or 10**9))
    return {"category": category, "labels": progress.REVIEW_CATEGORIES, "counts": counts, "items": items}


@router.get("/reviews")
def reviews(category: str | None = None, db: Session = Depends(get_db)):
    if category and category not in progress.REVIEW_CATEGORIES:
        raise AppError(422, "VALIDATION_ERROR", "알 수 없는 복습 분류")
    return _review_list(db, category)


@router.get("/reviews/today")
def reviews_today(db: Session = Depends(get_db)):
    return _review_list(db, "due")


@router.get("/reviews/weak")
def reviews_weak(db: Session = Depends(get_db)):
    data = _review_list(db, None)
    data["items"] = [i for i in data["items"] if i["status"]["level"] == 1 or i["status"]["wrong_count"] >= 2]
    data["category"] = "weak"
    return data


# ------------------------------------------------------------------ statistics
@router.get("/statistics")
def statistics(days: int = Query(30, ge=0, le=3650), db: Session = Depends(get_db)):
    today = clock.today()
    start = today - timedelta(days=days - 1) if days else None
    active = _active_ids(db)
    statuses = {k: v for k, v in progress.status_map(db).items() if k in active}

    logs = list(db.scalars(select(StudyLog).order_by(StudyLog.log_date)))
    all_log_dates = {l.log_date for l in logs}
    plogs = [l for l in logs if start is None or l.log_date >= start]
    sessions = list(db.scalars(select(TestSession).where(TestSession.status == "submitted")))
    psess = [s for s in sessions if start is None or s.submitted_date >= start]

    first = start or (min(all_log_dates) if all_log_dates else today)
    daily = {}
    d = first
    while d <= today:
        daily[d] = {"date": d, "new_words": 0, "studied_words": 0, "tests": 0, "avg_score": None, "minutes": 0.0,
                    "_scores": []}
        d += timedelta(days=1)
    for l in plogs:
        row = daily.get(l.log_date)
        if not row:
            continue
        row["minutes"] += l.duration_seconds / 60
        if l.kind == "study":
            row["new_words"] += l.new_word_count
            row["studied_words"] += l.word_count
    for s in psess:
        row = daily.get(s.submitted_date)
        if row:
            row["tests"] += 1
            row["_scores"].append(s.score or 0)
    for row in daily.values():
        sc = row.pop("_scores")
        row["avg_score"] = round(sum(sc) / len(sc), 1) if sc else None
        row["minutes"] = round(row["minutes"], 1)

    sess_ids = [s.id for s in psess]
    answers = list(db.scalars(select(TestAnswer).where(TestAnswer.session_id.in_(sess_ids)))) if sess_ids else []

    def rate(xs):
        return {"total": len(xs), "rate": round(sum(SCORES[a.verdict] for a in xs) / len(xs) * 100, 1) if xs else None}

    by_dir = {dname: rate([a for a in answers if a.direction == dname]) for dname in ("en_ko", "ko_en")}
    cats: dict[str, list] = defaultdict(list)
    for a in answers:
        cats[a.category or "미분류"].append(a)
    by_cat = sorted(({"category": c, **rate(v)} for c, v in cats.items()), key=lambda x: x["rate"] or 0)

    level_dist = {lv: 0 for lv in range(5)}
    for wid in active:
        level_dist[statuses.get(wid, progress.EMPTY_STATUS)["level"]] += 1

    top = sorted(((w, s) for w, s in statuses.items() if s["wrong_count"] > 0),
                 key=lambda x: (-x[1]["wrong_count"], x[1]["correct_count"]))[:20]
    words = {w.id: w for w in db.scalars(select(Word).where(Word.id.in_([w for w, _ in top])).options(*load_options()))}
    top_out = [{**word_brief(words[w], s)} for w, s in top if w in words]

    cal_start = today - timedelta(days=364)
    cal: dict[date, dict] = {}
    for l in logs:
        if l.log_date >= cal_start:
            c = cal.setdefault(l.log_date, {"date": l.log_date, "words": 0, "minutes": 0.0, "tests": 0})
            c["words"] += l.word_count if l.kind == "study" else 0
            c["tests"] += 1 if l.kind == "test" else 0
            c["minutes"] = round(c["minutes"] + l.duration_seconds / 60, 1)

    return {
        "range": {"days": days, "start": start, "end": today},
        "totals": {
            "registered": len(active),
            "studied": sum(1 for s in statuses.values() if s["first_studied_date"] or s["total_tests"]),
            "mastered": level_dist[4],
            "weak": level_dist[1],
            "tests": len(psess),
            "answers": len(answers),
            "study_minutes_period": round(sum(l.duration_seconds for l in plogs) / 60, 1),
            "study_minutes_total": round(sum(l.duration_seconds for l in logs) / 60, 1),
            "streak": _streak(all_log_dates, today),
            "longest_streak": _longest_streak(all_log_dates),
            "avg_score": round(sum(s.score or 0 for s in psess) / len(psess), 1) if psess else None,
        },
        "daily": list(daily.values())[-366:],
        "by_direction": by_dir,
        "by_category": by_cat,
        "level_distribution": [{"level": k, "count": v} for k, v in level_dist.items()],
        "top_wrong": top_out,
        "calendar": sorted(cal.values(), key=lambda x: x["date"]),
    }
