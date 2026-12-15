from datetime import date, timedelta

from app.services.review_scheduler import apply_event, initial_state, overall_level, replay

D0 = date(2026, 12, 1)


def d(n):
    return D0 + timedelta(days=n)


def test_initial_next_review_is_d_plus_1():
    assert initial_state(D0).next_review_date == d(1)


def test_on_time_schedule_follows_offsets():
    s = replay(D0, [(d(1), "correct"), (d(3), "correct"), (d(7), "correct"), (d(14), "correct")])
    assert s.stage == 4 and s.next_review_date == d(30) and s.level == 4
    s = apply_event(s, "correct", d(30))
    assert s.stage == 5 and s.next_review_date == d(90)


def test_late_review_counts_from_actual_date():
    s = replay(D0, [(d(1), "correct"), (d(5), "correct")])  # due d(3), done 2 days late
    assert s.stage == 2 and s.next_review_date == d(5 + 4)


def test_same_day_correct_does_not_advance():
    s = replay(D0, [(D0, "correct"), (D0, "correct")])
    assert s.stage == 0 and s.next_review_date == d(1) and s.level == 2


def test_wrong_then_same_day_retest_correct_not_long_term():
    s = replay(D0, [(d(1), "correct"), (d(3), "wrong"), (d(3), "correct")])
    assert s.stage == 0 and s.next_review_date == d(4)
    assert s.level == 2  # recovered from weak but not familiar


def test_partial_keeps_stage_next_day():
    s = replay(D0, [(d(1), "correct"), (d(3), "partial")])
    assert s.stage == 1 and s.next_review_date == d(4) and s.level == 2


def test_wrong_and_dont_know_reset():
    for r in ("wrong", "dont_know"):
        s = replay(D0, [(d(1), "correct"), (d(3), "correct"), (d(5), r)])
        assert s.stage == 0 and s.level == 1 and s.next_review_date == d(6)


def test_mastered_then_wrong_becomes_review_target():
    s = replay(D0, [(d(1), "correct"), (d(3), "correct"), (d(7), "correct"), (d(14), "correct")])
    assert s.level == 4 and s.mastered_at == d(14)
    apply_event(s, "wrong", d(20))
    assert s.level == 1 and s.mastered_at is None and s.next_review_date == d(21)


def test_mastery_requires_distinct_days():
    s = replay(D0, [(d(1), "correct")] * 10)
    assert s.level == 2  # 10 correct answers on one day != mastery


def test_counts_and_streak():
    s = replay(D0, [(d(0), "correct"), (d(1), "wrong"), (d(2), "dont_know"), (d(3), "partial"), (d(4), "correct")])
    assert (s.total_tests, s.correct_count, s.wrong_count, s.dont_know_count, s.partial_count) == (5, 2, 1, 1, 1)
    assert s.streak == 1 and s.last_wrong_date == d(2)


def test_overall_level():
    assert overall_level(4, 4) == 4
    assert overall_level(4, 0) == 2  # one direction only is never mastered
    assert overall_level(4, 2) == 2
    assert overall_level(4, 1) == 1
    assert overall_level(0, 0) == 0
