"""End-to-end API scenarios (maps to PRD §14 verification list)."""
import json
from datetime import date, timedelta

from app import clock
from tests.conftest import sample_items

D0 = date(2026, 12, 1)


def words_by_name(client):
    items = client.get("/api/words", params={"page_size": 500}).json()["items"]
    return {w["word"]: w for w in items}


def make_test(client, scope, count=20, **kw):
    cfg = {"scope": scope, "count": count, **kw}
    return client.post("/api/tests", json={"config": cfg})


def answer_all(test, answer_fn):
    return {str(q["id"]): answer_fn(q) for q in test["questions"]}


def correct_answer(q, by_word_id):
    w = by_word_id[q["word_id"]]
    return w["meanings"][0]["meaning"].split(",")[0] if q["direction"] == "en_ko" else w["word"]


# 1, 2 -----------------------------------------------------------------------
def test_import_and_no_duplicates(client):
    text = json.dumps(sample_items()[:5], ensure_ascii=False)
    pv = client.post("/api/words/import/preview", json={"format": "json", "text": text}).json()
    assert (pv["total"], pv["new"], pv["duplicates"], pv["invalid"]) == (5, 5, 0, 0)
    r = client.post("/api/words/import", json={"format": "json", "text": text})
    assert r.json()["created"] == 5
    # re-import: duplicates detected, nothing new created
    pv = client.post("/api/words/import/preview", json={"format": "json", "text": text}).json()
    assert pv["new"] == 0 and pv["unchanged"] == 5
    r = client.post("/api/words/import", json={"format": "json", "text": text, "on_duplicate": "update"})
    assert r.json()["created"] == 0
    assert len(words_by_name(client)) == 5
    # direct create of an existing word -> 409
    r = client.post("/api/words", json={"word": "Apply", "meanings": [{"partOfSpeech": "verb", "meaning": "x"}]})
    assert r.status_code == 409 and r.json()["error"]["code"] == "DUPLICATE_WORD"


def test_import_update_mode_and_invalid(client):
    items = sample_items()[:2]
    client.post("/api/words/import", json={"format": "json", "text": json.dumps(items, ensure_ascii=False)})
    changed = [dict(items[0], phonetic="/x/"), {"word": "", "meanings": []}, {"word": "newword"}]
    pv = client.post("/api/words/import/preview",
                     json={"format": "json", "text": json.dumps(changed, ensure_ascii=False)}).json()
    assert pv["updates"] == 1 and pv["invalid"] == 2 and pv["missing_required"] >= 1
    r = client.post("/api/words/import", json={"format": "json", "text": json.dumps(changed), "on_duplicate": "update"})
    assert r.status_code == 422  # invalid rows -> whole import rejected (transaction)
    assert words_by_name(client)["apply"]["phonetic"] == "/əˈplaɪ/"
    r = client.post("/api/words/import", json={"format": "json", "text": json.dumps(changed), "on_duplicate": "update",
                                               "skip_invalid": True})
    assert r.json()["updated"] == 1
    assert words_by_name(client)["apply"]["phonetic"] == "/x/"


def test_import_csv_and_markdown(client):
    csv_text = "번호,단어,발음기호,DAY,주제,품사·뜻,연어,허용답안\n101,invoice,/ˈɪnvɔɪs/,5,회계,명. 송장,issue an invoice=송장을 발행하다,청구서;인보이스\n"
    r = client.post("/api/words/import", json={"format": "csv", "text": csv_text})
    assert r.json()["created"] == 1
    md = """| 번호 | 단어 | 발음기호 | 품사·뜻 | 연어·관련 어휘 | 복습 표시 |
|---|---|---|---|---|---|
| 102 | receipt | /rɪˈsiːt/ | 명. 영수증 | keep the receipt | |
| 103 | refund | /ˈriːfʌnd/ | 명. 환불 / 동. 환불하다 | full refund | 🔁 |"""
    r = client.post("/api/words/import", json={"format": "markdown", "text": md})
    assert r.json()["created"] == 2
    w = words_by_name(client)
    assert w["invoice"]["meanings"][0]["answers"] == ["청구서", "인보이스"]
    assert [m["pos"] for m in w["refund"]["meanings"]] == ["noun", "verb"]
    assert w["receipt"]["collocations"][0]["phrase"] == "keep the receipt"


# 4 --------------------------------------------------------------------------
def test_manual_review_mark(client, sample):
    wid = words_by_name(client)["vacancy"]["id"]
    assert client.put(f"/api/words/{wid}/review-mark", json={"marked": True}).json()["manual_review"]
    rv = client.get("/api/reviews", params={"category": "manual"}).json()
    assert [i["word"] for i in rv["items"]] == ["vacancy"]
    client.put(f"/api/words/{wid}/review-mark", json={"marked": False})
    assert client.get("/api/reviews", params={"category": "manual"}).json()["items"] == []


# 5, 6, 7 --------------------------------------------------------------------
def test_create_test_scope_ratio_and_draft(client, sample):
    t = make_test(client, {"type": "day", "day": 1}, 20, direction="mixed", en_ko_ratio=50)
    assert t.status_code == 201, t.text
    t = t.json()
    assert len(t["questions"]) == 20
    day1 = {w["id"] for w in words_by_name(client).values() if w["day"] == 1}
    assert {q["word_id"] for q in t["questions"]} <= day1
    assert len({q["word_id"] for q in t["questions"]}) == 20  # no duplicate words
    dirs = [q["direction"] for q in t["questions"]]
    assert dirs.count("en_ko") == 10 and dirs.count("ko_en") == 10
    assert dirs == sorted(dirs)  # Part A then Part B
    assert "expected" not in t["questions"][0]  # no answers before submission
    # ratio 70/30
    t2 = make_test(client, {"type": "day", "day": 2}, 10, en_ko_ratio=70).json()
    assert [q["direction"] for q in t2["questions"]].count("en_ko") == 7
    # draft persists across reload
    q0 = t["questions"][0]["id"]
    client.patch(f"/api/tests/{t['id']}/draft", json={"answers": {str(q0): "임시 답안"}, "elapsed_seconds": 42})
    again = client.get(f"/api/tests/{t['id']}").json()
    assert again["questions"][0]["user_answer"] == "임시 답안" and again["elapsed_seconds"] == 42
    assert [q["id"] for q in again["questions"]] == [q["id"] for q in t["questions"]]  # fixed order


def test_not_enough_words(client, sample):
    r = make_test(client, {"type": "study_set", "day": 1, "set_index": 1}, 30)
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "NOT_ENOUGH_WORDS" and r.json()["error"]["details"]["available"] == 20


def test_ambiguous_ko_prompt_gets_hint(client, sample):
    t = make_test(client, {"type": "ids", "word_ids": [words_by_name(client)["hire"]["id"]]}, 1, direction="ko_en").json()
    assert "h___" in t["questions"][0]["prompt_detail"]  # hire/employ both '고용하다'


# 8, 9, 10, 11, 12, 13, 15 ----------------------------------------------------
def test_grading_regrade_review_retest_flow(client, sample):
    words = words_by_name(client)
    by_id = {w["id"]: w for w in words.values()}
    ids = [words[x]["id"] for x in ("applicant", "employee", "salary", "vacancy")]
    t = make_test(client, {"type": "ids", "word_ids": ids}, 4, direction="en_ko").json()
    answers = {}
    for q in t["questions"]:
        name = by_id[q["word_id"]]["word"]
        answers[str(q["id"])] = {"applicant": "신청자", "employee": "고용주", "salary": "?", "vacancy": "빈자리"}[name]
    r = client.post(f"/api/tests/{t['id']}/submit", json={"answers": answers, "elapsed_seconds": 30}).json()
    verdicts = {by_id[q["word_id"]]["word"]: q["verdict"] for q in r["questions"]}
    assert verdicts == {"applicant": "correct", "employee": "wrong", "salary": "dont_know", "vacancy": "correct"}
    assert r["score"] == 50.0 and r["result"]["counts"]["wrong"] == 1

    # 15: duplicate submission is a no-op
    r2 = client.post(f"/api/tests/{t['id']}/submit", json={"answers": {}}).json()
    assert r2["already_submitted"] is True
    emp = client.get(f"/api/words/{words['employee']['id']}").json()
    assert emp["status"]["en_ko"]["total_tests"] == 1

    # 11: wrong answers auto-registered for review
    rv = client.get("/api/reviews", params={"category": "recent_wrong"}).json()
    assert {i["word"] for i in rv["items"]} == {"employee", "salary"}
    assert emp["status"]["en_ko"]["level"] == 1 and emp["status"]["review_target"]

    # 10: manual regrade updates score + proficiency consistently
    emp_q = next(q for q in r["questions"] if q["word_id"] == words["employee"]["id"])
    r3 = client.patch(f"/api/test-answers/{emp_q['id']}", json={"verdict": "correct"}).json()
    assert r3["score"] == 75.0
    emp = client.get(f"/api/words/{words['employee']['id']}").json()
    assert emp["status"]["en_ko"]["level"] == 2 and emp["status"]["en_ko"]["wrong_count"] == 0

    # 9: register answer as accepted for future tests
    sal_q = next(q for q in r["questions"] if q["word_id"] == words["salary"]["id"])
    vac_q = next(q for q in r["questions"] if q["word_id"] == words["vacancy"]["id"])
    assert vac_q["verdict"] == "correct"

    # 12: retest wrong only (salary = dont_know)
    rt = make_test(client, {"type": "session", "session_id": t["id"], "verdicts": ["wrong", "dont_know"]}, 1).json()
    assert [q["word_id"] for q in rt["questions"]] == [words["salary"]["id"]]
    assert rt["parent_id"] == t["id"]
    rr = client.post(f"/api/tests/{rt['id']}/submit", json={"answers": {str(rt['questions'][0]['id']): "급여"}}).json()
    assert rr["questions"][0]["verdict"] == "correct"
    # 13: ko_en direction untouched by en_ko tests
    sal = client.get(f"/api/words/{words['salary']['id']}").json()
    assert sal["status"]["ko_en"] is None and sal["status"]["en_ko"]["total_tests"] == 2
    # same-day retest correct does not advance stage
    assert sal["status"]["en_ko"]["stage"] == 0
    assert sal_q["verdict"] == "dont_know"


def test_accept_answer_registration(client, sample):
    w = words_by_name(client)["deadline"]
    t = make_test(client, {"type": "ids", "word_ids": [w["id"]]}, 1, direction="en_ko").json()
    q = t["questions"][0]
    r = client.post(f"/api/tests/{t['id']}/submit", json={"answers": {str(q["id"]): "데드라인"}}).json()
    assert r["questions"][0]["verdict"] == "wrong"
    r = client.patch(f"/api/test-answers/{q['id']}", json={"verdict": "correct", "accept_answer": True}).json()
    assert r["registered"] == "데드라인"
    t2 = make_test(client, {"type": "ids", "word_ids": [w["id"]]}, 1, direction="en_ko").json()
    r2 = client.post(f"/api/tests/{t2['id']}/submit", json={"answers": {str(t2["questions"][0]["id"]): "데드라인"}}).json()
    assert r2["questions"][0]["verdict"] == "correct"


def test_directions_independent_and_schedule(client, sample):
    w = words_by_name(client)["submit"]
    client.post("/api/study/complete", json={"word_ids": [w["id"]], "duration_seconds": 60})
    st = client.get(f"/api/words/{w['id']}").json()["status"]
    assert st["first_studied_date"] == D0.isoformat() and st["next_review_date"] == (D0 + timedelta(1)).isoformat()

    def run(direction, ans, day):
        clock.set_today(day)
        t = make_test(client, {"type": "ids", "word_ids": [w["id"]]}, 1, direction=direction).json()
        client.post(f"/api/tests/{t['id']}/submit", json={"answers": {str(t["questions"][0]["id"]): ans}})

    run("en_ko", "제출하다", D0 + timedelta(1))
    run("ko_en", "sumbit", D0 + timedelta(1))  # typo -> partial
    st = client.get(f"/api/words/{w['id']}").json()["status"]
    assert st["en_ko"]["stage"] == 1 and st["en_ko"]["next_review_date"] == (D0 + timedelta(3)).isoformat()
    assert st["ko_en"]["last_result"] == "partial" and st["ko_en"]["next_review_date"] == (D0 + timedelta(2)).isoformat()
    # 14: due review shows up (incl. overdue) on later day
    clock.set_today(D0 + timedelta(10))
    due = client.get("/api/reviews/today").json()
    assert w["id"] in [i["id"] for i in due["items"]]
    assert due["counts"]["overdue"] >= 1


# 16 -------------------------------------------------------------------------
def test_edit_word_keeps_history(client, sample):
    w = words_by_name(client)["agenda"]
    t = make_test(client, {"type": "ids", "word_ids": [w["id"]]}, 1, direction="en_ko").json()
    client.post(f"/api/tests/{t['id']}/submit", json={"answers": {str(t["questions"][0]["id"]): "안건"}})
    r = client.patch(f"/api/words/{w['id']}", json={"data": {"meanings": [{"partOfSpeech": "noun", "meaning": "의제"}]},
                                                     "memo": "회의 관련"})
    assert r.status_code == 200 and r.json()["memo"] == "회의 관련"
    old = client.get(f"/api/tests/{t['id']}").json()
    assert old["questions"][0]["expected"].startswith("명. 안건") and old["questions"][0]["verdict"] == "correct"
    detail = client.get(f"/api/words/{w['id']}").json()
    assert len(detail["history"]) == 1 and detail["status"]["en_ko"]["total_tests"] == 1
    # archive (not delete) a tested word; permanent delete refused
    assert client.delete(f"/api/words/{w['id']}", params={"permanent": True}).status_code == 409
    assert client.delete(f"/api/words/{w['id']}").json()["archived"]
    assert client.get(f"/api/tests/{t['id']}").status_code == 200
    assert "agenda" not in words_by_name(client)


# 17, 18 ---------------------------------------------------------------------
def test_persistence_and_backup_restore(client, sample, tmp_data):
    from app import database

    database.reset_engine()  # simulate restart (new connections)
    assert len(words_by_name(client)) == 40
    b = client.get("/api/backup")
    assert b.status_code == 200 and b.content[:15] == b"SQLite format 3"
    backup_bytes = b.content
    client.delete("/api/sample")
    assert words_by_name(client) == {}
    bad = client.post("/api/restore", files={"file": ("x.db", b"not a db", "application/octet-stream")})
    assert bad.status_code == 422
    r = client.post("/api/restore", files={"file": ("b.db", backup_bytes, "application/octet-stream")})
    assert r.status_code == 200, r.text
    assert r.json()["pre_restore_backup"].endswith("pre-restore.db")
    assert len(words_by_name(client)) == 40
    assert len(client.get("/api/backups").json()["items"]) >= 2


# 19 -------------------------------------------------------------------------
def test_dashboard_and_statistics_reflect_data(client):
    d = client.get("/api/dashboard").json()
    assert d["registered_words"] == 0 and d["recent_accuracy"] is None and d["streak"] == 0
    client.post("/api/sample/load")
    ids = [w["id"] for w in client.get("/api/study/words", params={"type": "study_set", "day": 1, "set_index": 1}).json()["items"]]
    assert len(ids) == 20
    client.post("/api/study/complete", json={"word_ids": ids, "duration_seconds": 600})
    t = make_test(client, {"type": "study_set", "day": 1, "set_index": 1}, 10).json()
    client.post(f"/api/tests/{t['id']}/submit", json={"answers": {}})
    d = client.get("/api/dashboard").json()
    assert d["today_new"] == 20 and d["studied_words"] == 20 and d["streak"] == 1
    assert d["recent_accuracy"] == 0.0 and d["current_day"] == 2
    s = client.get("/api/statistics", params={"days": 7}).json()
    assert s["totals"]["studied"] == 20 and s["totals"]["tests"] == 1 and s["totals"]["weak"] == 10
    assert s["daily"][-1]["new_words"] == 20 and s["daily"][-1]["minutes"] == 10.0
    assert len(s["top_wrong"]) == 10


# security ---------------------------------------------------------------------
def test_local_guard(client):
    r = client.post("/api/sample/load", headers={"X-TOEIC-Lab": ""})
    assert r.status_code == 403
    r = client.post("/api/sample/load", headers={"Origin": "https://evil.example"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "FORBIDDEN_ORIGIN"
    r = client.get("/api/health", headers={"Host": "evil.example"})
    assert r.status_code == 403
    assert client.get("/api/health").json()["status"] == "ok"


def test_settings_validation_and_batch_rebuild(client, sample):
    assert len(client.get("/api/study-sets").json()["items"]) == 2
    client.patch("/api/settings", json={"batch_size": 10})
    assert len(client.get("/api/study-sets").json()["items"]) == 4
    r = client.patch("/api/settings", json={"review_offsets": [3, 1]})
    assert r.status_code == 422
