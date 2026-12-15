"""Single source of 'today' (Asia/Seoul). Tests monkeypatch `_override_today`."""
from datetime import date, datetime, timezone
from zoneinfo import ZoneInfo

KST = ZoneInfo("Asia/Seoul")
_override_today: date | None = None


def now_utc() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def today() -> date:
    if _override_today is not None:
        return _override_today
    return datetime.now(KST).date()


def to_kst_date(dt_utc_naive: datetime) -> date:
    return dt_utc_naive.replace(tzinfo=timezone.utc).astimezone(KST).date()


def set_today(d: date | None) -> None:
    global _override_today
    _override_today = d
