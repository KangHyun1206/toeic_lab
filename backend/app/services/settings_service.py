from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator
from sqlalchemy.orm import Session

from app.models import Setting


class AppSettings(BaseModel):
    target_words: int = Field(3000, ge=1, le=100000)
    daily_new_words: int = Field(100, ge=1, le=1000)
    batch_size: int = Field(20, ge=5, le=200)
    default_question_count: int = Field(20, ge=1, le=500)
    en_ko_ratio: int = Field(50, ge=0, le=100)  # percent of en->ko in mixed tests
    target_accuracy: int = Field(90, ge=50, le=100)
    review_offsets: list[int] = Field(default_factory=lambda: [1, 3, 7, 14, 30])
    speech_rate: float = Field(0.9, ge=0.5, le=2.0)
    speech_voice: str | None = None
    theme: Literal["system", "light", "dark"] = "system"

    @field_validator("review_offsets")
    @classmethod
    def _offsets(cls, v: list[int]) -> list[int]:
        if not (2 <= len(v) <= 10) or any(x < 1 for x in v) or any(b <= a for a, b in zip(v, v[1:])):
            raise ValueError("복습 주기는 2~10개의 증가하는 양의 정수여야 합니다 (예: 1,3,7,14,30)")
        return v


SETTINGS_KEY = "app"


def get_settings(db: Session) -> AppSettings:
    row = db.get(Setting, SETTINGS_KEY)
    return AppSettings.model_validate(row.value if row else {})


def update_settings(db: Session, patch: dict[str, Any]) -> tuple[AppSettings, AppSettings]:
    old = get_settings(db)
    new = AppSettings.model_validate({**old.model_dump(), **patch})
    row = db.get(Setting, SETTINGS_KEY)
    if row:
        row.value = new.model_dump()
    else:
        db.add(Setting(key=SETTINGS_KEY, value=new.model_dump()))
    db.flush()
    return old, new


def get_value(db: Session, key: str, default: Any = None) -> Any:
    row = db.get(Setting, key)
    return row.value if row else default


def set_value(db: Session, key: str, value: Any) -> None:
    row = db.get(Setting, key)
    if row:
        row.value = value
    else:
        db.add(Setting(key=key, value=value))
    db.flush()
