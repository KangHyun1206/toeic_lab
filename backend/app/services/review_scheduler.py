"""Proficiency + spaced repetition. Pure functions; DB replay lives in services/progress.py.

Rules (docs/ARCHITECTURE.md §6):
- stage = number of spaced reviews passed (0..5), offsets O = [1,3,7,14,30] days from first study.
- correct on/after due date -> stage+1, next = T + (O[stage]-O[stage-1]); stage 5 -> next = T + 2*O[-1]
- correct before due (same-day retest / early) -> no stage change, next unchanged
- partial -> stage kept, next = T+1
- wrong / dont_know -> stage 0, next = T+1 (weak)
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta

DEFAULT_OFFSETS = [1, 3, 7, 14, 30]
LEVEL_LABELS = {0: "미학습", 1: "취약", 2: "학습 중", 3: "익숙함", 4: "숙달"}


@dataclass
class ProgressState:
    stage: int = 0
    next_review_date: date | None = None
    level: int = 0
    total_tests: int = 0
    correct_count: int = 0
    partial_count: int = 0
    wrong_count: int = 0
    dont_know_count: int = 0
    streak: int = 0
    last_result: str | None = None
    last_tested_date: date | None = None
    last_wrong_date: date | None = None
    mastered_at: date | None = None


def initial_state(first_date: date, offsets: list[int] = DEFAULT_OFFSETS) -> ProgressState:
    return ProgressState(next_review_date=first_date + timedelta(days=offsets[0]))


def compute_level(s: ProgressState) -> int:
    if s.total_tests == 0:
        return 0
    if s.last_result in ("wrong", "dont_know"):
        return 1
    if s.last_result == "partial" or s.stage <= 1:
        return 2
    if s.stage <= 3:
        return 3
    return 4


def apply_event(s: ProgressState, result: str, on: date, offsets: list[int] = DEFAULT_OFFSETS) -> ProgressState:
    s.total_tests += 1
    s.last_result = result
    s.last_tested_date = on
    if result == "correct":
        s.correct_count += 1
        s.streak += 1
        due = s.next_review_date is None or on >= s.next_review_date
        if due:
            s.stage = min(s.stage + 1, len(offsets))
            if s.stage < len(offsets):
                gap = offsets[s.stage] - offsets[s.stage - 1]
            else:
                gap = offsets[-1] * 2
            s.next_review_date = on + timedelta(days=gap)
    elif result == "partial":
        s.partial_count += 1
        s.streak = 0
        s.next_review_date = on + timedelta(days=1)
    elif result in ("wrong", "dont_know"):
        if result == "wrong":
            s.wrong_count += 1
        else:
            s.dont_know_count += 1
        s.streak = 0
        s.stage = 0
        s.last_wrong_date = on
        s.next_review_date = on + timedelta(days=1)
    else:
        raise ValueError(result)
    s.level = compute_level(s)
    if s.level == 4 and s.mastered_at is None:
        s.mastered_at = on
    elif s.level != 4:
        s.mastered_at = None
    return s


def replay(first_date: date, events: list[tuple[date, str]], offsets: list[int] = DEFAULT_OFFSETS) -> ProgressState:
    """events: chronological (date, verdict). first_date = first study date or first test date."""
    s = initial_state(first_date, offsets)
    for on, result in events:
        apply_event(s, result, on, offsets)
    return s


def overall_level(en_ko: int, ko_en: int) -> int:
    if en_ko == 1 or ko_en == 1:
        return 1
    if en_ko == 0 and ko_en == 0:
        return 0
    if en_ko == 0 or ko_en == 0:
        return min(2, max(en_ko, ko_en))
    return min(en_ko, ko_en)
