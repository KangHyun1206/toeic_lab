import { z } from "zod";
import type { Question } from "@/types";
import { storage } from "@/utils";

/** Local copy of answers — survives a refresh even if the last server save didn't finish. */
const draftSchema = z.object({
  answers: z.record(z.string(), z.string()),
  elapsed: z.number().nonnegative(),
  savedAt: z.number(),
});
export type LocalDraft = z.infer<typeof draftSchema>;

export const draftKey = (testId: number) => `toeiclab.test.${testId}`;

export function loadLocalDraft(testId: number): LocalDraft | null {
  const parsed = draftSchema.safeParse(storage.get(draftKey(testId), null));
  return parsed.success ? parsed.data : null;
}

export function saveLocalDraft(testId: number, d: LocalDraft) {
  storage.set(draftKey(testId), d);
}

export function clearLocalDraft(testId: number) {
  storage.remove(draftKey(testId));
}

/** Server answers are the base; local answers win where present (they are at least as new). */
export function mergeAnswers(questions: Question[], local: LocalDraft | null): Record<number, string> {
  const out: Record<number, string> = {};
  for (const q of questions) {
    const l = local?.answers[String(q.id)];
    out[q.id] = l !== undefined ? l : (q.user_answer ?? "");
  }
  return out;
}

export function isDontKnow(v: string) {
  const t = v.trim();
  return t === "?" || t === "？";
}

export function isAnswered(v: string | undefined) {
  return !!v && v.trim().length > 0;
}
