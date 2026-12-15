"""Parse / validate / preview / apply vocabulary imports.

Formats: json (standard object or list, or {"words": [...]}) | csv | markdown (table).
apply_import() runs inside the caller's transaction: any error -> rollback, existing data untouched.
"""
from __future__ import annotations

import csv
import io
import json
import re
from typing import Any, Literal

from pydantic import BaseModel, Field, ValidationError, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Word
from app.services.words import RELATION_TYPES, apply_payload, canon_pos, load_options, word_key, word_to_payload


class ImportError_(ValueError):
    pass


# ------------------------------------------------------------------ schema
class MeaningIn(BaseModel):
    partOfSpeech: str
    meaning: str = Field(min_length=1, max_length=300)
    acceptedAnswers: list[str] = []

    @field_validator("partOfSpeech")
    @classmethod
    def _pos(cls, v: str) -> str:
        c = canon_pos(v)
        if not c:
            raise ValueError(f"알 수 없는 품사: {v}")
        return c


class CollocationIn(BaseModel):
    phrase: str = Field(min_length=1, max_length=200)
    meaning: str | None = None


class RelatedIn(BaseModel):
    word: str = Field(min_length=1, max_length=120)
    type: str = "derivative"
    note: str | None = None

    @field_validator("type")
    @classmethod
    def _type(cls, v: str) -> str:
        v = v.strip().lower()
        if v not in RELATION_TYPES:
            raise ValueError(f"관계 유형은 {sorted(RELATION_TYPES)} 중 하나여야 합니다: {v}")
        return v


class ExampleIn(BaseModel):
    sentence: str = Field(min_length=1)
    translation: str | None = None


class WordIn(BaseModel):
    number: int | None = Field(default=None, ge=1)
    word: str = Field(min_length=1, max_length=120)
    phonetic: str | None = None
    day: int | None = Field(default=None, ge=1)
    category: str | None = None
    meanings: list[MeaningIn] = Field(min_length=1)
    acceptedSpellings: list[str] = []
    collocations: list[CollocationIn] = []
    relatedWords: list[RelatedIn] = []
    examples: list[ExampleIn] = []
    source: str | None = None

    @field_validator("word")
    @classmethod
    def _word(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("단어가 비어 있습니다")
        return v


FIELD_KO = {"word": "단어", "meanings": "뜻", "number": "번호", "day": "DAY", "partOfSpeech": "품사", "meaning": "뜻"}


def _fmt_errors(e: ValidationError) -> list[str]:
    out = []
    for err in e.errors():
        loc = ".".join(FIELD_KO.get(str(p), str(p)) for p in err["loc"])
        msg = err["msg"].replace("Value error, ", "")
        if err["type"] == "missing":
            msg = "필수 항목 누락"
        elif err["type"] == "too_short" and err["loc"] and err["loc"][-1] == "meanings":
            msg = "뜻이 최소 1개 필요합니다"
        out.append(f"{loc}: {msg}" if loc else msg)
    return out


# ------------------------------------------------------------------ parsers
def _split_list(s: str | None) -> list[str]:
    if not s:
        return []
    return [x.strip() for x in re.split(r"[;|]", s) if x.strip()]


_POS_PREFIX = re.compile(r"^\s*([A-Za-z가-힣]{1,5})\s*\.\s*(.+)$")


def parse_pos_meanings(text: str, default_pos: str | None = None) -> list[dict[str, Any]]:
    """'동. 지원하다, 적용하다 / 명. 지원' -> meanings list."""
    out = []
    for chunk in re.split(r"\s*/\s*|<br\s*/?>|\n", text or ""):
        chunk = chunk.strip()
        if not chunk:
            continue
        m = _POS_PREFIX.match(chunk)
        if m and canon_pos(m.group(1)):
            out.append({"partOfSpeech": m.group(1), "meaning": m.group(2).strip()})
        else:
            out.append({"partOfSpeech": default_pos or "other", "meaning": chunk})
    return out


def _int_or_none(v: Any) -> Any:
    if v is None or (isinstance(v, str) and not v.strip()):
        return None
    if isinstance(v, str) and v.strip().isdigit():
        return int(v.strip())
    return v


CSV_ALIASES = {
    "number": ["number", "no", "번호"],
    "word": ["word", "단어", "영어"],
    "phonetic": ["phonetic", "발음기호", "발음"],
    "day": ["day"],
    "category": ["category", "주제", "카테고리"],
    "partOfSpeech": ["partofspeech", "pos", "품사"],
    "meaning": ["meaning", "뜻", "품사·뜻", "품사/뜻", "meanings"],
    "acceptedAnswers": ["acceptedanswers", "허용답안", "허용 답안"],
    "acceptedSpellings": ["acceptedspellings", "허용철자", "허용 철자"],
    "collocations": ["collocations", "연어", "연어·관련 어휘", "연어/관련 어휘"],
    "derivatives": ["derivatives", "파생어"],
    "synonyms": ["synonyms", "유의어"],
    "confusables": ["confusables", "혼동어휘", "혼동 어휘"],
    "example": ["example", "예문"],
    "exampleTranslation": ["exampletranslation", "예문해석", "예문 해석"],
    "source": ["source", "출처"],
}


def _canon_header(h: str) -> str | None:
    k = h.strip().lower().replace("﻿", "")
    for canon, aliases in CSV_ALIASES.items():
        if k in aliases:
            return canon
    return None


def _flat_row_to_obj(row: dict[str, str]) -> dict[str, Any]:
    meanings = parse_pos_meanings(row.get("meaning", ""), row.get("partOfSpeech") or None)
    accepted = _split_list(row.get("acceptedAnswers"))
    if meanings and accepted:
        meanings[0]["acceptedAnswers"] = accepted
    colls = []
    for c in _split_list(row.get("collocations")):
        phrase, _, meaning = c.partition("=")
        colls.append({"phrase": phrase.strip(), "meaning": meaning.strip() or None})
    related = (
        [{"word": w, "type": "derivative"} for w in _split_list(row.get("derivatives"))]
        + [{"word": w, "type": "synonym"} for w in _split_list(row.get("synonyms"))]
        + [{"word": w, "type": "confusable"} for w in _split_list(row.get("confusables"))]
    )
    examples = []
    if row.get("example", "").strip():
        examples.append({"sentence": row["example"].strip(), "translation": (row.get("exampleTranslation") or "").strip() or None})
    obj: dict[str, Any] = {
        "number": _int_or_none(row.get("number")),
        "word": (row.get("word") or "").strip(),
        "phonetic": (row.get("phonetic") or "").strip() or None,
        "day": _int_or_none(row.get("day")),
        "category": (row.get("category") or "").strip() or None,
        "meanings": meanings,
        "acceptedSpellings": _split_list(row.get("acceptedSpellings")),
        "collocations": colls,
        "relatedWords": related,
        "examples": examples,
    }
    if row.get("source"):
        obj["source"] = row["source"].strip()
    return obj


def parse_json(text: str) -> list[Any]:
    try:
        data = json.loads(text)
    except json.JSONDecodeError as e:
        raise ImportError_(f"JSON 형식 오류 (줄 {e.lineno}, 열 {e.colno}): {e.msg}") from e
    if isinstance(data, dict) and isinstance(data.get("words"), list):
        data = data["words"]
    if isinstance(data, dict):
        data = [data]
    if not isinstance(data, list):
        raise ImportError_("JSON 최상위는 단어 객체, 배열, 또는 {\"words\": [...]} 이어야 합니다.")
    return data


def parse_csv(text: str) -> list[Any]:
    reader = csv.reader(io.StringIO(text.lstrip("﻿")))
    rows = [r for r in reader if any(c.strip() for c in r)]
    if not rows:
        raise ImportError_("CSV에 데이터가 없습니다.")
    headers = [_canon_header(h) for h in rows[0]]
    if "word" not in headers or "meaning" not in headers:
        raise ImportError_("CSV 헤더에 word(단어)와 meaning(뜻) 열이 필요합니다.")
    out = []
    for r in rows[1:]:
        row = {h: (r[i] if i < len(r) else "") for i, h in enumerate(headers) if h}
        out.append(_flat_row_to_obj(row))
    return out


def parse_markdown(text: str) -> list[Any]:
    lines = [ln.strip() for ln in text.splitlines() if ln.strip().startswith("|")]
    if len(lines) < 2:
        raise ImportError_("Markdown 표를 찾을 수 없습니다. '| 단어 | 뜻 |' 형식의 헤더가 필요합니다.")

    def cells(ln: str) -> list[str]:
        return [c.strip() for c in ln.strip().strip("|").split("|")]

    headers = [_canon_header(h) for h in cells(lines[0])]
    if "word" not in headers or "meaning" not in headers:
        raise ImportError_("표 헤더에 단어와 뜻(또는 품사·뜻) 열이 필요합니다.")
    out = []
    for ln in lines[1:]:
        cs = cells(ln)
        if all(re.fullmatch(r":?-{2,}:?", c) for c in cs if c):
            continue
        row = {h: (cs[i] if i < len(cs) else "") for i, h in enumerate(headers) if h}
        # markdown collocation column often mixes phrases separated by commas
        if row.get("collocations") and ";" not in row["collocations"]:
            row["collocations"] = row["collocations"].replace(",", ";")
        out.append(_flat_row_to_obj(row))
    return out


def parse(fmt: str, text: str) -> list[Any]:
    if len(text) > 10_000_000:
        raise ImportError_("데이터가 너무 큽니다 (최대 10MB).")
    if fmt == "json":
        return parse_json(text)
    if fmt == "csv":
        return parse_csv(text)
    if fmt == "markdown":
        return parse_markdown(text)
    raise ImportError_(f"지원하지 않는 형식: {fmt}")


# ------------------------------------------------------------------ preview / apply
Status = Literal["new", "update", "unchanged", "invalid"]


def _comparable(payload: dict[str, Any]) -> dict[str, Any]:
    p = json.loads(json.dumps(payload, ensure_ascii=False))
    p.pop("source", None)
    for m in p.get("meanings", []):
        m.pop("userAnswers", None)
    for r in p.get("relatedWords", []):
        r.setdefault("note", None)
    return p


def analyze(db: Session, raw_items: list[Any], default_source: str | None = None) -> dict[str, Any]:
    existing_by_key = {w.word_key: w for w in db.scalars(select(Word).options(*load_options()))}
    number_owner = {w.number: w.word_key for w in existing_by_key.values() if w.number is not None}
    items = []
    seen_keys: dict[str, int] = {}
    seen_numbers: dict[int, int] = {}
    for idx, raw in enumerate(raw_items):
        row: dict[str, Any] = {"index": idx + 1, "word": None, "status": "invalid", "errors": [], "data": None}
        if not isinstance(raw, dict):
            row["errors"] = ["객체 형식이 아닙니다"]
            items.append(row)
            continue
        row["word"] = raw.get("word")
        try:
            w = WordIn.model_validate(raw)
        except ValidationError as e:
            row["errors"] = _fmt_errors(e)
            items.append(row)
            continue
        data = w.model_dump()
        if not data.get("source"):
            data["source"] = default_source
        key = word_key(w.word)
        errors = []
        if key in seen_keys:
            errors.append(f"파일 내 중복 단어 ({seen_keys[key]}행과 동일)")
        if w.number is not None:
            if w.number in seen_numbers:
                errors.append(f"파일 내 중복 번호 ({seen_numbers[w.number]}행과 동일)")
            owner = number_owner.get(w.number)
            if owner is not None and owner != key:
                errors.append(f"번호 {w.number}는 이미 다른 단어({existing_by_key[owner].word})가 사용 중")
        seen_keys.setdefault(key, idx + 1)
        if w.number is not None:
            seen_numbers.setdefault(w.number, idx + 1)
        row["data"] = data
        if errors:
            row["errors"] = errors
        elif key in existing_by_key:
            ex = existing_by_key[key]
            row["existing_id"] = ex.id
            same = _comparable(word_to_payload(ex)) == _comparable({**data, "acceptedSpellings": data["acceptedSpellings"]})
            row["status"] = "unchanged" if same else "update"
        else:
            row["status"] = "new"
        items.append(row)

    counts = {s: sum(1 for i in items if i["status"] == s) for s in ("new", "update", "unchanged", "invalid")}
    missing = sum(1 for i in items if any("필수 항목 누락" in e or "최소 1개" in e for e in i["errors"]))
    return {
        "total": len(items),
        "new": counts["new"],
        "duplicates": counts["update"] + counts["unchanged"],
        "updates": counts["update"],
        "unchanged": counts["unchanged"],
        "invalid": counts["invalid"],
        "missing_required": missing,
        "items": items,
    }


def apply_import(
    db: Session, raw_items: list[Any], on_duplicate: Literal["skip", "update"], *, default_source: str | None = None,
    is_sample: bool = False, allow_invalid: bool = False,
) -> dict[str, Any]:
    report = analyze(db, raw_items, default_source)
    if report["invalid"] and not allow_invalid:
        raise ImportError_(f"유효하지 않은 항목 {report['invalid']}개가 있어 가져오기를 중단했습니다.")
    created = updated = skipped = 0
    for item in report["items"]:
        st = item["status"]
        if st == "invalid":
            skipped += 1
            continue
        data = dict(item["data"])
        if is_sample:
            data["isSample"] = True
        if st == "new":
            w = Word(word=data["word"], word_key=word_key(data["word"]), is_sample=is_sample)
            db.add(w)
            apply_payload(db, w, data)
            db.flush()
            created += 1
        elif st == "update" and on_duplicate == "update":
            w = db.get(Word, item["existing_id"])
            apply_payload(db, w, data)
            db.flush()
            updated += 1
        else:
            skipped += 1
    return {"created": created, "updated": updated, "skipped": skipped, "total": report["total"]}
