import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type { Scope } from "@/types";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function pad3(n: number | null | undefined) {
  return n == null ? "—" : String(n).padStart(3, "0");
}

export function formatDuration(sec: number) {
  if (!sec) return "0분";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h) return `${h}시간 ${m}분`;
  if (m) return `${m}분 ${s ? `${s}초` : ""}`.trim();
  return `${s}초`;
}

export function formatClock(sec: number) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function formatDate(d: string | null | undefined) {
  if (!d) return "—";
  const [y, m, day] = d.slice(0, 10).split("-");
  return `${y}.${m}.${day}`;
}

export function shortDate(d: string | null | undefined) {
  if (!d) return "—";
  const [, m, day] = d.slice(0, 10).split("-");
  return `${Number(m)}/${Number(day)}`;
}

export function pct(v: number | null | undefined) {
  return v == null ? "—" : `${Math.round(v * 10) / 10}%`;
}

export const DIRECTION_LABEL = { en_ko: "영 → 한", ko_en: "한 → 영" } as const;

export function scopeToParams(s: Scope): Record<string, string | number | undefined> {
  return {
    type: s.type,
    day: s.day,
    set_index: s.set_index,
    category: s.category,
    start: s.start,
    end: s.end,
    ids: s.word_ids?.join(","),
  };
}

export function scopeFromParams(p: URLSearchParams): Scope | null {
  const type = p.get("type") as Scope["type"] | null;
  if (!type) return null;
  const num = (k: string) => (p.get(k) ? Number(p.get(k)) : undefined);
  return {
    type,
    day: num("day"),
    set_index: num("set_index"),
    category: p.get("category") ?? undefined,
    start: num("start"),
    end: num("end"),
    word_ids: p.get("ids") ? p.get("ids")!.split(",").map(Number).filter(Boolean) : undefined,
  };
}

export function scopeKey(s: Scope) {
  return JSON.stringify(scopeToParams(s));
}

export function scopeLabel(s: Scope): string {
  switch (s.type) {
    case "study_set":
      return `DAY ${s.day} - 묶음 ${s.set_index}`;
    case "day":
      return `DAY ${s.day}`;
    case "category":
      return `주제: ${s.category}`;
    case "range":
      return `번호 ${s.start}~${s.end}`;
    case "ids":
      return `선택한 어휘 ${s.word_ids?.length ?? 0}개`;
    case "today":
      return "오늘 학습한 어휘";
    case "all_studied":
      return "지금까지 학습한 전체 어휘";
    case "review_due":
      return "복습 예정 어휘";
    case "wrong":
      return "오답 어휘";
    case "weak":
      return "취약 어휘";
    case "session":
      return `테스트 #${s.session_id}`;
  }
}

/** localStorage JSON helpers (never throw) */
export const storage = {
  get<T>(key: string, fallback: T): T {
    try {
      const v = localStorage.getItem(key);
      return v == null ? fallback : (JSON.parse(v) as T);
    } catch {
      return fallback;
    }
  },
  set(key: string, value: unknown) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* quota */
    }
  },
  remove(key: string) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  },
};
