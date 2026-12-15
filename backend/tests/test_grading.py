import pytest

from app.services.grading import edit_distance, grade, grade_en_ko, grade_ko_en, normalize_en

APPLICANT_KEY = {"meanings": [{"pos": "noun", "meaning": "지원자", "answers": ["지원자", "신청자"]}]}
APPLY_KEY = {
    "meanings": [{"pos": "verb", "meaning": "지원하다, 적용하다", "answers": ["신청하다"]}],
}


def ko_en_key(answer, **kw):
    return {"answer": answer, "spellings": kw.get("spellings", []),
            "same_meaning_words": kw.get("same", []), "other_words": kw.get("others", [])}


# ---- English answers (ko -> en)
@pytest.mark.parametrize("ans", ["applicant", "Applicant", "  APPLICANT ", "an applicant", "applicant."])
def test_en_normalization_correct(ans):
    assert grade_ko_en(ans, ko_en_key("applicant")).verdict == "correct"


def test_en_registered_variant_and_accents():
    key = ko_en_key("résumé", spellings=["resume", "resumé"])
    assert grade_ko_en("resume", key).verdict == "correct"
    assert grade_ko_en("résumé", key).verdict == "correct"
    key2 = ko_en_key("cancellation", spellings=["cancelation"])
    assert grade_ko_en("cancelation", key2).verdict == "correct"


def test_en_typo_partial_needs_review():
    r = grade_ko_en("aplicant", ko_en_key("applicant"))
    assert r.verdict == "partial" and r.needs_review


def test_en_short_word_no_typo_leniency():
    assert grade_ko_en("hiro", ko_en_key("hire")).verdict == "wrong"


def test_en_known_different_word_is_wrong_even_if_close():
    r = grade_ko_en("employer", ko_en_key("employee", others=["employer", "employ"]))
    assert r.verdict == "wrong" and "employer" in r.note


def test_en_completely_different_word_wrong():
    assert grade_ko_en("salary", ko_en_key("applicant")).verdict == "wrong"


def test_en_same_meaning_word_partial_review():
    r = grade_ko_en("wage", ko_en_key("salary", same=["wage"]))
    assert r.verdict == "partial" and r.needs_review


@pytest.mark.parametrize("ans", ["", "  ", "?", "모름", None])
def test_dont_know(ans):
    assert grade_ko_en(ans, ko_en_key("apply")).verdict == "dont_know"
    assert grade_en_ko(ans, APPLY_KEY).verdict == "dont_know"


# ---- Korean answers (en -> ko)
@pytest.mark.parametrize("ans", ["지원자", "신청자", " 지원자 ", "지원자.", "지원 자"])
def test_ko_accepted_answers(ans):
    assert grade_en_ko(ans, APPLICANT_KEY).verdict == "correct"


def test_ko_one_of_multiple_meanings_ok_by_default():
    assert grade_en_ko("적용하다", APPLY_KEY).verdict == "correct"
    assert grade_en_ko("지원하다, 적용하다", APPLY_KEY).verdict == "correct"


def test_ko_require_all_meanings():
    key = {"meanings": [{"pos": "verb", "meaning": "지원하다"}, {"pos": "verb", "meaning": "적용하다"}], "require_all": True}
    assert grade_en_ko("지원하다", key).verdict == "partial"
    assert grade_en_ko("지원하다, 적용하다", key).verdict == "correct"


def test_ko_ending_variation():
    assert grade_en_ko("지원함", APPLY_KEY).verdict == "correct"  # same POS family
    r = grade_en_ko("지원", APPLY_KEY)  # noun vs verb
    assert r.verdict == "partial" and r.needs_review


def test_ko_mixed_correct_and_wrong_is_partial():
    r = grade_en_ko("지원하다, 해고하다", APPLY_KEY)
    assert r.verdict == "partial" and r.needs_review


def test_ko_similar_string_different_meaning_not_correct():
    # 지원금 contains 지원 but means 'subsidy' — must not be correct
    assert grade_en_ko("지원금", APPLICANT_KEY).verdict == "wrong"
    assert grade_en_ko("지원서", APPLICANT_KEY).verdict == "wrong"


def test_ko_parenthesized_accepted():
    key = {"meanings": [{"pos": "verb", "meaning": "(일자리에) 지원하다"}]}
    assert grade_en_ko("지원하다", key).verdict == "correct"
    assert grade_en_ko("일자리에 지원하다", key).verdict == "correct"


def test_ko_wrong():
    assert grade_en_ko("고용주", APPLICANT_KEY).verdict == "wrong"


def test_dispatch_and_scores():
    assert grade("en_ko", "지원자", APPLICANT_KEY).score == 1.0
    assert grade("ko_en", "aplicant", ko_en_key("applicant")).score == 0.5
    with pytest.raises(ValueError):
        grade("xx", "a", {})


def test_edit_distance():
    assert edit_distance("abc", "abc") == 0
    assert edit_distance("abc", "acb") == 1  # transposition
    assert edit_distance("kitten", "sitting") == 3
    assert normalize_en("To  Apply") == "apply"
