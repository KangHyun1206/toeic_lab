"""Answer grading. Pure functions only — operates on the answer-key snapshot stored with each question.

Verdicts: correct (1.0) | partial (0.5) | wrong (0) | dont_know (0).
See docs/ARCHITECTURE.md §8 for the rules.
"""
from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field
from typing import Any

SCORES = {"correct": 1.0, "partial": 0.5, "wrong": 0.0, "dont_know": 0.0}
VERDICTS = tuple(SCORES)
DONT_KNOW_TOKENS = {"", "?", "？", "모름", "모르겠음", "모르겠다", "pass"}


@dataclass
class GradeResult:
    verdict: str
    needs_review: bool = False
    note: str | None = None
    matched: list[str] = field(default_factory=list)

    @property
    def score(self) -> float:
        return SCORES[self.verdict]


def is_dont_know(answer: str | None) -> bool:
    return answer is None or unicodedata.normalize("NFKC", answer).strip().lower() in DONT_KNOW_TOKENS


# ---------------------------------------------------------------- English
def strip_accents(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", s) if not unicodedata.combining(c))


_EN_LEADING = re.compile(r"^(to|a|an|the)\s+")


def normalize_en(s: str) -> str:
    s = strip_accents(unicodedata.normalize("NFKC", s)).lower().strip()
    s = s.replace("’", "'").replace("‘", "'")
    s = re.sub(r"[.,!?;:\"]+$", "", s)
    s = re.sub(r"\s+", " ", s).strip()
    s = _EN_LEADING.sub("", s)
    return s


def edit_distance(a: str, b: str) -> int:
    """Damerau-Levenshtein (optimal string alignment)."""
    la, lb = len(a), len(b)
    d = [[0] * (lb + 1) for _ in range(la + 1)]
    for i in range(la + 1):
        d[i][0] = i
    for j in range(lb + 1):
        d[0][j] = j
    for i in range(1, la + 1):
        for j in range(1, lb + 1):
            cost = 0 if a[i - 1] == b[j - 1] else 1
            d[i][j] = min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
            if i > 1 and j > 1 and a[i - 1] == b[j - 2] and a[i - 2] == b[j - 1]:
                d[i][j] = min(d[i][j], d[i - 2][j - 2] + 1)
    return d[la][lb]


def typo_threshold(length: int) -> int:
    if length >= 8:
        return 2
    if length >= 5:
        return 1
    return 0


def grade_ko_en(answer: str | None, key: dict[str, Any]) -> GradeResult:
    """Korean prompt -> English answer.

    key: {"answer": str, "spellings": [str], "same_meaning_words": [str], "other_words": [str]}
      other_words: known words (DB words near in spelling + related/derivative words) that are NOT the answer.
    """
    if is_dont_know(answer):
        return GradeResult("dont_know")
    a = normalize_en(answer or "")
    accepted = {normalize_en(x) for x in [key["answer"], *key.get("spellings", [])] if x}
    if a in accepted:
        return GradeResult("correct", matched=[a])

    same = {normalize_en(x): x for x in key.get("same_meaning_words", [])}
    if a in same:
        return GradeResult("partial", True, f"같은 뜻의 다른 단어({same[a]})입니다. 의도한 답: {key['answer']}")

    others = {normalize_en(x): x for x in key.get("other_words", [])}
    if a in others:
        return GradeResult("wrong", False, f"다른 단어({others[a]})를 입력했습니다.")

    best = min(accepted, key=lambda t: edit_distance(a, t))
    dist = edit_distance(a, best)
    if 0 < dist <= typo_threshold(len(best)):
        return GradeResult("partial", True, f"철자 오류로 판단 (편집 거리 {dist}): {best}")
    return GradeResult("wrong")


# ---------------------------------------------------------------- Korean
_KO_PUNCT = re.compile(r"[.,!?~·…'\"“”‘’`\-_:]")
_KO_SPLIT = re.compile(r"[,/;、，]|\s+또는\s+")
_PAREN = re.compile(r"\([^)]*\)|\[[^\]]*\]")
# suffixes whose presence/absence changes part of speech (지원 vs 지원하다)
_KO_SUFFIXES = (
    "시키다", "스럽다", "스러운", "하다", "되다", "하는", "되는", "하기", "적인", "적으로", "이다",
    "롭다", "로운", "함", "한", "된", "됨", "적", "의", "히", "게", "인",
)


def normalize_ko(s: str) -> str:
    s = unicodedata.normalize("NFC", unicodedata.normalize("NFKC", s)).strip().lower()
    s = _KO_PUNCT.sub("", s)
    return re.sub(r"\s+", "", s)


def ko_variants(text: str) -> set[str]:
    """'(일자리에) 지원하다' -> {'일자리에지원하다', '지원하다'}"""
    out = {normalize_ko(text.replace("(", "").replace(")", "").replace("[", "").replace("]", ""))}
    out.add(normalize_ko(_PAREN.sub("", text)))
    return {x for x in out if x}


def split_items(text: str) -> list[str]:
    return [p.strip() for p in _KO_SPLIT.split(text) if p.strip()]


def ko_core(s: str) -> tuple[str, bool]:
    """Strip one POS-bearing suffix. Returns (core, had_suffix)."""
    for suf in _KO_SUFFIXES:
        if s.endswith(suf) and len(s) - len(suf) >= 2:
            return s[: -len(suf)], True
    return s, False


def _match_item(item: str, meanings: list[dict[str, Any]]) -> tuple[str, int | None]:
    """Return ('exact'|'stem'|'contains'|'none', meaning_index)."""
    norm = normalize_ko(item)
    if not norm:
        return "none", None
    stem_hit = contains_hit = None
    for idx, m in enumerate(meanings):
        accepted: set[str] = set()
        for src in [*split_items(m.get("meaning", "")), *m.get("answers", [])]:
            accepted |= ko_variants(src)
        if norm in accepted:
            return "exact", idx
        n_core, n_suf = ko_core(norm)
        for acc in accepted:
            a_core, a_suf = ko_core(acc)
            if n_core == a_core:
                if n_suf and a_suf:
                    return "exact", idx  # 고용함 ~ 고용하다: same POS family, only ending differs
                stem_hit = stem_hit if stem_hit is not None else idx
            elif len(acc) >= 2 and len(norm) >= 2 and (acc in norm or norm in acc):
                contains_hit = contains_hit if contains_hit is not None else idx
    if stem_hit is not None:
        return "stem", stem_hit
    if contains_hit is not None:
        return "contains", contains_hit
    return "none", None


def grade_en_ko(answer: str | None, key: dict[str, Any]) -> GradeResult:
    """English prompt -> Korean answer.

    key: {"meanings": [{"pos": str, "meaning": str, "answers": [str]}], "require_all": bool}
    """
    if is_dont_know(answer):
        return GradeResult("dont_know")
    meanings = key.get("meanings", [])
    items = split_items(answer or "") or [answer or ""]
    results = [_match_item(it, meanings) for it in items]
    kinds = [k for k, _ in results]
    hit_meanings = {idx for k, idx in results if k == "exact"}

    if all(k == "exact" for k in kinds):
        if key.get("require_all") and len(hit_meanings) < len(meanings):
            return GradeResult("partial", False, f"뜻 {len(meanings)}개 중 {len(hit_meanings)}개만 답했습니다.")
        return GradeResult("correct", matched=items)
    if "exact" in kinds:
        bad = [it for it, (k, _) in zip(items, results) if k != "exact"]
        return GradeResult("partial", True, f"일부 답안이 등록된 뜻과 다릅니다: {', '.join(bad)}")
    if "stem" in kinds:
        return GradeResult("partial", True, "어미/품사 형태가 등록된 뜻과 다릅니다.")
    if "contains" in kinds:
        return GradeResult("wrong", True, "등록된 뜻과 일부만 겹칩니다. 의미가 같다면 정답으로 수정하세요.")
    return GradeResult("wrong")


def grade(direction: str, answer: str | None, key: dict[str, Any]) -> GradeResult:
    if direction == "en_ko":
        return grade_en_ko(answer, key)
    if direction == "ko_en":
        return grade_ko_en(answer, key)
    raise ValueError(f"unknown direction {direction}")
