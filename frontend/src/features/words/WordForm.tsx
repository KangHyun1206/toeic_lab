import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/input";
import { api, errorMessage } from "@/services/api";
import type { WordFull } from "@/types";

/** Line-based editor ↔ standard import JSON. */
const lines = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean);
const parts = (l: string) => l.split("|").map((x) => x.trim());
const list = (s: string) => s.split(/[;,]/).map((x) => x.trim()).filter(Boolean);

const formSchema = z.object({
  word: z.string().trim().min(1, "단어를 입력하세요"),
  number: z.number().int().positive().nullable(),
  day: z.number().int().positive().nullable(),
  meanings: z.array(z.object({ partOfSpeech: z.string().min(1), meaning: z.string().min(1) })).min(1, "뜻을 한 줄 이상 입력하세요 (형식: 품사 | 뜻 | 허용답안)"),
});

export function toFormState(w?: WordFull) {
  return {
    number: w?.number?.toString() ?? "",
    word: w?.word ?? "",
    phonetic: w?.phonetic ?? "",
    day: w?.day?.toString() ?? "",
    category: w?.category ?? "",
    meanings: w ? w.meanings.map((m) => [m.pos, m.meaning, m.answers.filter((a) => !w.user_answers.includes(a)).join("; ")].join(" | ")).join("\n") : "",
    spellings: w ? w.spellings.filter((s) => s.origin === "import").map((s) => s.spelling).join(", ") : "",
    collocations: w ? w.collocations.map((c) => [c.phrase, c.meaning ?? ""].join(" | ")).join("\n") : "",
    relations: w ? w.relations.map((r) => [r.word, r.type].join(" | ")).join("\n") : "",
    examples: w ? w.examples.map((e) => [e.sentence, e.translation ?? ""].join(" | ")).join("\n") : "",
    source: w?.source ?? "",
    memo: w?.memo ?? "",
  };
}
type FormState = ReturnType<typeof toFormState>;

export function toPayload(f: FormState) {
  const num = (s: string) => (s.trim() ? Number(s) : null);
  return {
    number: num(f.number),
    word: f.word.trim(),
    phonetic: f.phonetic.trim() || null,
    day: num(f.day),
    category: f.category.trim() || null,
    meanings: lines(f.meanings).map((l) => {
      const [pos, meaning, acc] = parts(l);
      return meaning === undefined ? { partOfSpeech: "other", meaning: pos, acceptedAnswers: [] } : { partOfSpeech: pos, meaning, acceptedAnswers: list(acc ?? "") };
    }),
    acceptedSpellings: list(f.spellings),
    collocations: lines(f.collocations).map((l) => {
      const [phrase, meaning] = parts(l);
      return { phrase, meaning: meaning || null };
    }),
    relatedWords: lines(f.relations).map((l) => {
      const [word, type] = parts(l);
      return { word, type: type || "derivative" };
    }),
    examples: lines(f.examples).map((l) => {
      const [sentence, translation] = parts(l);
      return { sentence, translation: translation || null };
    }),
    source: f.source.trim() || null,
  };
}

export function WordForm({ open, word, onClose }: { open: boolean; word?: WordFull; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState<FormState>(() => toFormState(word));
  const set = (k: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  const save = useMutation({
    mutationFn: () => {
      const payload = toPayload(f);
      const v = formSchema.safeParse(payload);
      if (!v.success) throw new Error(v.error.issues[0].message);
      return word
        ? api.patch(`/api/words/${word.id}`, { data: payload, memo: f.memo.trim() || null })
        : api.post("/api/words", { ...payload, memo: f.memo.trim() || null });
    },
    onSuccess: () => {
      toast.success(word ? "단어를 수정했습니다. 학습 이력은 유지됩니다." : "단어를 추가했습니다.");
      ["words", "word", "words-meta", "study-sets", "study-words", "dashboard"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent wide title={word ? `단어 수정: ${word.word}` : "어휘 추가"} description="여러 값은 줄바꿈으로 구분합니다. 한 줄 안의 항목은 | 로 구분하세요.">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
          className="grid gap-3 sm:grid-cols-6"
        >
          <Field label="단어 *" className="sm:col-span-2">
            <Input value={f.word} onChange={set("word")} autoFocus required />
          </Field>
          <Field label="발음기호" className="sm:col-span-2">
            <Input value={f.phonetic} onChange={set("phonetic")} placeholder="/əˈplaɪ/" />
          </Field>
          <Field label="학습 번호" className="sm:col-span-1">
            <Input type="number" min={1} value={f.number} onChange={set("number")} />
          </Field>
          <Field label="DAY" className="sm:col-span-1">
            <Input type="number" min={1} value={f.day} onChange={set("day")} />
          </Field>
          <Field label="주제" className="sm:col-span-3">
            <Input value={f.category} onChange={set("category")} placeholder="인사 및 채용" />
          </Field>
          <Field label="허용 철자 (쉼표 구분)" className="sm:col-span-3">
            <Input value={f.spellings} onChange={set("spellings")} placeholder="resume, resumé" />
          </Field>
          <Field label="품사 | 뜻 | 허용 답안(;) *" className="sm:col-span-6" hint="예: noun | 지원자 | 신청자; 응모자  — 품사: noun, verb, adjective, adverb, preposition, conjunction, phrase 또는 명/동/형/부">
            <Textarea rows={3} value={f.meanings} onChange={set("meanings")} />
          </Field>
          <Field label="연어 (표현 | 뜻)" className="sm:col-span-3">
            <Textarea rows={3} value={f.collocations} onChange={set("collocations")} />
          </Field>
          <Field label="관련 어휘 (단어 | derivative·synonym·antonym·confusable)" className="sm:col-span-3">
            <Textarea rows={3} value={f.relations} onChange={set("relations")} />
          </Field>
          <Field label="예문 (문장 | 해석)" className="sm:col-span-6">
            <Textarea rows={2} value={f.examples} onChange={set("examples")} />
          </Field>
          <Field label="출처" className="sm:col-span-2">
            <Input value={f.source} onChange={set("source")} />
          </Field>
          <Field label="메모" className="sm:col-span-4">
            <Input value={f.memo} onChange={set("memo")} />
          </Field>
          <DialogFooter className="sm:col-span-6">
            <Button variant="outline" onClick={onClose}>
              취소
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {word ? "저장" : "추가"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
