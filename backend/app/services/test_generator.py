"""Question generation (docs/ARCHITECTURE.md §7). Seeded + persisted, so a test never changes after creation."""
from __future__ import annotations

import random
from typing import Literal

from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import clock
from app.models import TestAnswer, TestSession, Word
from app.repositories.scope import Scope, describe, resolve_session_pairs, resolve_word_ids
from app.services import progress
from app.services.grading import edit_distance, ko_variants, normalize_en, split_items
from app.services.words import POS_KO, load_options

BUCKET_RATIOS = {"weak": 0.40, "new": 0.40, "review": 0.15, "mastered": 0.05}
BUCKET_ORDER = ("weak", "new", "review", "mastered")


class TestConfig(BaseModel):
    __test__ = False
    scope: Scope
    count: int = Field(20, ge=1, le=500)
    direction: Literal["en_ko", "ko_en", "mixed"] = "mixed"
    en_ko_ratio: int = Field(50, ge=0, le=100)
    prioritize_weak: bool = False
    prioritize_recent_wrong: bool = False
    exclude_mastered: bool = False
    shuffle: bool = True
    time_limit_minutes: int | None = Field(None, ge=1, le=300)
    first_letter_hint: bool = False
    require_all_meanings: bool = False
    mode: Literal["batch", "focus"] = "batch"


class NotEnoughWords(Exception):
    def __init__(self, available: int, requested: int):
        super().__init__(f"출제 가능한 어휘는 {available}개입니다 (요청 {requested}문항).")
        self.available = available
        self.requested = requested


def bucket_of(s: dict | None, today) -> str:
    if s is None or s["total_tests"] == 0:
        return "new"
    if s["level"] == 1 or "recent_wrong" in progress.categories_for(s, today) or s["wrong_count"] >= 2:
        return "weak"
    if s["level"] == 4:
        return "mastered"
    return "review"


def select_words(
    candidates: list[int], n: int, statuses: dict[int, dict], cfg: TestConfig, rng: random.Random, today,
) -> list[int]:
    if len(candidates) <= n:
        chosen = list(candidates)
        return chosen
    buckets: dict[str, list[int]] = {b: [] for b in BUCKET_ORDER}
    for wid in candidates:
        buckets[bucket_of(statuses.get(wid), today)].append(wid)
    for b in BUCKET_ORDER:
        rng.shuffle(buckets[b])
    if cfg.prioritize_recent_wrong:
        buckets["weak"].sort(key=lambda w: (statuses[w]["last_wrong_date"] or today.min), reverse=True)
    elif cfg.prioritize_weak:
        buckets["weak"].sort(key=lambda w: (statuses[w]["level"] != 1, -statuses[w]["wrong_count"]))

    quotas = {b: round(n * r) for b, r in BUCKET_RATIOS.items()}
    if cfg.prioritize_weak or cfg.prioritize_recent_wrong:
        quotas["weak"] = min(len(buckets["weak"]), n)
        rest = n - quotas["weak"]
        others = ("new", "review", "mastered")
        tot = sum(BUCKET_RATIOS[b] for b in others)
        for b in others:
            quotas[b] = round(rest * BUCKET_RATIOS[b] / tot)
    chosen: list[int] = []
    for b in BUCKET_ORDER:
        chosen += buckets[b][: quotas[b]]
    chosen = chosen[:n]
    taken = set(chosen)
    for b in BUCKET_ORDER:  # fill shortages by priority
        for wid in buckets[b]:
            if len(chosen) >= n:
                break
            if wid not in taken:
                chosen.append(wid)
                taken.add(wid)
    return chosen


def _ko_answer_set(w: Word) -> set[str]:
    out: set[str] = set()
    for m in w.meanings:
        for src in [*split_items(m.meaning), *(a.answer for a in m.answers)]:
            out |= ko_variants(src)
    return out


def _meaning_display(w: Word) -> str:
    return " / ".join(f"{POS_KO.get(m.part_of_speech, m.part_of_speech)}. {m.meaning}" for m in w.meanings)


def build_question(w: Word, direction: str, cfg: TestConfig, all_words: list[Word], ko_index: dict[str, set[int]]) -> dict:
    pos_label = "·".join(dict.fromkeys(POS_KO.get(m.part_of_speech, m.part_of_speech) for m in w.meanings))
    if direction == "en_ko":
        return {
            "prompt": w.word,
            "prompt_detail": None,
            "expected": {
                "answer_display": _meaning_display(w),
                "meanings": [
                    {"pos": m.part_of_speech, "meaning": m.meaning, "answers": [a.answer for a in m.answers]}
                    for m in w.meanings
                ],
                "require_all": cfg.require_all_meanings,
            },
        }
    same_ids = set()
    for k in _ko_answer_set(w):
        same_ids |= ko_index.get(k, set())
    same_ids.discard(w.id)
    by_id = {x.id: x for x in all_words}
    same_words = sorted({by_id[i].word for i in same_ids if i in by_id})
    target = normalize_en(w.word)
    others = {x.word for x in all_words if x.id != w.id and x.id not in same_ids
              and abs(len(normalize_en(x.word)) - len(target)) <= 2
              and edit_distance(normalize_en(x.word), target) <= 2}
    others |= {r.related_word for r in w.relations if normalize_en(r.related_word) != target}
    detail = [pos_label]
    if cfg.first_letter_hint or same_words:
        detail.append(f"{w.word[0]}{'_' * (len(w.word) - 1)} ({len(w.word)}글자)")
    return {
        "prompt": " / ".join(m.meaning for m in w.meanings),
        "prompt_detail": " · ".join(detail),
        "expected": {
            "answer_display": w.word,
            "answer": w.word,
            "spellings": [s.spelling for s in w.spellings],
            "same_meaning_words": same_words,
            "other_words": sorted(others),
        },
    }


def create_test(db: Session, cfg: TestConfig, parent_id: int | None = None, seed: int | None = None) -> TestSession:
    today = clock.today()
    seed = seed if seed is not None else random.randrange(2**31)
    rng = random.Random(seed)
    statuses = progress.status_map(db)

    if cfg.scope.type == "session":
        pairs = resolve_session_pairs(db, cfg.scope)
        if not pairs:
            raise NotEnoughWords(0, cfg.count)
        if cfg.exclude_mastered:
            pairs = [(w, d) for w, d in pairs if statuses.get(w, {}).get("level") != 4]
        n = len(pairs)
        scope_total = n
    else:
        candidates = resolve_word_ids(db, cfg.scope)
        if cfg.exclude_mastered:
            candidates = [w for w in candidates if statuses.get(w, {}).get("level") != 4]
        scope_total = len(candidates)
        if cfg.count > len(candidates):
            raise NotEnoughWords(len(candidates), cfg.count)
        n = cfg.count
        chosen = select_words(candidates, n, statuses, cfg, rng, today)
        rng.shuffle(chosen)
        if cfg.direction == "mixed":
            n_en = round(n * cfg.en_ko_ratio / 100)
        else:
            n_en = n if cfg.direction == "en_ko" else 0
        pairs = [(w, "en_ko") for w in chosen[:n_en]] + [(w, "ko_en") for w in chosen[n_en:]]

    all_words = list(db.scalars(select(Word).where(Word.archived_at.is_(None)).options(*load_options())))
    by_id = {w.id: w for w in all_words}
    ko_index: dict[str, set[int]] = {}
    for w in all_words:
        for k in _ko_answer_set(w):
            ko_index.setdefault(k, set()).add(w.id)

    def order_key(p):
        w = by_id[p[0]]
        return (w.number is None, w.number or 0, w.id)

    part_a = [p for p in pairs if p[1] == "en_ko"]
    part_b = [p for p in pairs if p[1] == "ko_en"]
    for part in (part_a, part_b):
        if cfg.shuffle:
            rng.shuffle(part)
        else:
            part.sort(key=order_key)

    sess = TestSession(
        status="in_progress",
        config=cfg.model_dump(),
        seed=seed,
        mode=cfg.mode,
        scope_label=describe(cfg.scope)["label"],
        scope_total=scope_total,
        parent_id=parent_id,
        time_limit_seconds=cfg.time_limit_minutes * 60 if cfg.time_limit_minutes else None,
        total_questions=len(part_a) + len(part_b),
    )
    for pos, (wid, direction) in enumerate(part_a + part_b):
        w = by_id[wid]
        q = build_question(w, direction, cfg, all_words, ko_index)
        sess.answers.append(TestAnswer(
            position=pos, part="A" if direction == "en_ko" else "B", word_id=wid, direction=direction,
            category=w.category, **q,
        ))
    db.add(sess)
    db.flush()
    return sess
