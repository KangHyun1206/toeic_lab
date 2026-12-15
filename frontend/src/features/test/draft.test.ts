import { beforeEach, describe, expect, it } from "vitest";
import type { Question } from "@/types";
import { clearLocalDraft, isAnswered, isDontKnow, loadLocalDraft, mergeAnswers, saveLocalDraft } from "./draft";

const q = (id: number, user_answer: string | null): Question => ({
  id, position: id, part: "A", direction: "en_ko", prompt: "x", prompt_detail: null, user_answer, category: null, word_id: id,
});

describe("test draft", () => {
  beforeEach(() => localStorage.clear());
  it("local answers override server answers, server fills the rest", () => {
    const merged = mergeAnswers([q(1, "서버"), q(2, "서버2"), q(3, null)], { answers: { "1": "로컬" }, elapsed: 5, savedAt: 1 });
    expect(merged).toEqual({ 1: "로컬", 2: "서버2", 3: "" });
  });
  it("persists and validates local draft", () => {
    saveLocalDraft(7, { answers: { "1": "a" }, elapsed: 12, savedAt: 1 });
    expect(loadLocalDraft(7)?.elapsed).toBe(12);
    localStorage.setItem("toeiclab.test.8", JSON.stringify({ broken: true }));
    expect(loadLocalDraft(8)).toBeNull();
    clearLocalDraft(7);
    expect(loadLocalDraft(7)).toBeNull();
  });
  it("detects dont-know and answered", () => {
    expect(isDontKnow(" ? ")).toBe(true);
    expect(isDontKnow("？")).toBe(true);
    expect(isAnswered("  ")).toBe(false);
    expect(isAnswered("?")).toBe(true);
  });
});
