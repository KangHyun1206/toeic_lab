import { describe, expect, it } from "vitest";
import { formatClock, formatDuration, pad3, scopeFromParams, scopeLabel, scopeToParams } from "./index";

describe("utils", () => {
  it("pads learning numbers", () => {
    expect(pad3(2)).toBe("002");
    expect(pad3(null)).toBe("—");
  });
  it("formats durations", () => {
    expect(formatDuration(0)).toBe("0분");
    expect(formatDuration(65)).toBe("1분 5초");
    expect(formatDuration(3720)).toBe("1시간 2분");
    expect(formatClock(125)).toBe("02:05");
  });
  it("round-trips scope through URL params", () => {
    const s = { type: "study_set" as const, day: 3, set_index: 2 };
    const p = new URLSearchParams(Object.entries(scopeToParams(s)).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)]));
    expect(scopeFromParams(p)).toMatchObject(s);
    expect(scopeLabel(s)).toBe("DAY 3 - 묶음 2");
    const ids = scopeFromParams(new URLSearchParams("type=ids&ids=4,5,6"));
    expect(ids?.word_ids).toEqual([4, 5, 6]);
  });
});
