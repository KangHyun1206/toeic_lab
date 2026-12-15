import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, CircleHelp, Clock, Keyboard, Send } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { useConfirm } from "@/components/ConfirmDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Segmented } from "@/components/ui/segmented";
import { api, errorMessage } from "@/services/api";
import type { Question, TestSession } from "@/types";
import { cn, DIRECTION_LABEL, formatClock } from "@/utils";
import { clearLocalDraft, isAnswered, isDontKnow, loadLocalDraft, mergeAnswers, saveLocalDraft } from "./draft";

export function TestRunner({ test }: { test: TestSession }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { confirm, dialog } = useConfirm();
  const qs = test.questions;
  const local = useMemo(() => loadLocalDraft(test.id), [test.id]);
  const [answers, setAnswers] = useState<Record<number, string>>(() => mergeAnswers(qs, local));
  const [elapsed, setElapsed] = useState(() => Math.max(test.elapsed_seconds, local?.elapsed ?? 0));
  const [mode, setMode] = useState(test.mode);
  const [idx, setIdx] = useState(test.current_index ?? 0);
  const [showMissing, setShowMissing] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "error">("saved");
  const inputs = useRef<Record<number, HTMLInputElement | null>>({});
  const dirty = useRef<Set<number>>(new Set());
  const elapsedRef = useRef(elapsed);
  elapsedRef.current = elapsed;
  const submitted = useRef(false);

  const answeredCount = qs.filter((q) => isAnswered(answers[q.id])).length;
  const missing = qs.filter((q) => !isAnswered(answers[q.id]));
  const remaining = test.time_limit_seconds ? Math.max(0, test.time_limit_seconds - elapsed) : null;

  // ---- timer (only while tab visible)
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") setElapsed((e) => e + 1);
    }, 1000);
    return () => clearInterval(t);
  }, []);

  // ---- local draft on every change
  useEffect(() => {
    if (submitted.current) return;
    saveLocalDraft(test.id, { answers: Object.fromEntries(Object.entries(answers).map(([k, v]) => [k, v])), elapsed, savedAt: Date.now() });
  }, [answers, elapsed, test.id]);

  // ---- server draft (debounced, only changed answers)
  const flush = useCallback(
    async (extra?: { current_index?: number; mode?: "batch" | "focus" }) => {
      if (submitted.current) return;
      const ids = [...dirty.current];
      dirty.current.clear();
      setSaveState("saving");
      try {
        await api.patch(`/api/tests/${test.id}/draft`, {
          answers: Object.fromEntries(ids.map((id) => [id, answersRef.current[id] ?? ""])),
          elapsed_seconds: elapsedRef.current,
          ...extra,
        });
        setSaveState("saved");
      } catch {
        ids.forEach((id) => dirty.current.add(id));
        setSaveState("error");
      }
    },
    [test.id],
  );
  const answersRef = useRef(answers);
  answersRef.current = answers;
  useEffect(() => {
    if (!dirty.current.size) return;
    const t = setTimeout(() => flush(), 700);
    return () => clearTimeout(t);
  }, [answers, flush]);
  // periodic elapsed sync + flush on hide/unmount
  useEffect(() => {
    const t = setInterval(() => flush(), 20_000);
    const onHide = () => document.visibilityState === "hidden" && flush();
    document.addEventListener("visibilitychange", onHide);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onHide);
      flush();
    };
  }, [flush]);

  const setAnswer = (id: number, v: string) => {
    dirty.current.add(id);
    setAnswers((a) => ({ ...a, [id]: v }));
  };

  // ---- submit
  const submit = useMutation({
    mutationFn: () => api.post<TestSession>(`/api/tests/${test.id}/submit`, { answers: answersRef.current, elapsed_seconds: elapsedRef.current }),
    onSuccess: (res) => {
      submitted.current = true;
      clearLocalDraft(test.id);
      qc.setQueryData(["test", test.id], res);
      ["tests", "dashboard", "reviews", "statistics", "study-words", "words", "word"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      toast.success(res.already_submitted ? "이미 제출된 테스트입니다." : `채점 완료: ${res.score}점`);
      window.scrollTo(0, 0);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const openSubmit = useCallback(() => {
    setShowMissing(true);
    setConfirmOpen(true);
  }, []);

  // time limit -> auto submit
  useEffect(() => {
    if (remaining === 0 && !submitted.current && !submit.isPending) {
      toast.warning("제한 시간이 끝나 자동 제출합니다.");
      submit.mutate();
    }
  }, [remaining]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ctrl+Enter anywhere -> submit confirmation
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        openSubmit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openSubmit]);

  const goto = (i: number) => {
    const n = Math.max(0, Math.min(qs.length - 1, i));
    setIdx(n);
    flush({ current_index: n });
    setTimeout(() => inputs.current[qs[n].id]?.focus(), 0);
  };

  const onEnter = (e: React.KeyboardEvent<HTMLInputElement>, i: number) => {
    if (e.key !== "Enter" || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (mode === "focus") {
      if (i < qs.length - 1) goto(i + 1);
      else openSubmit();
    } else {
      const next = qs[i + 1];
      if (next) inputs.current[next.id]?.focus();
      else openSubmit();
    }
  };

  useEffect(() => {
    if (mode === "focus") setTimeout(() => inputs.current[qs[idx]?.id]?.focus(), 0);
    else setTimeout(() => inputs.current[qs.find((q) => !isAnswered(answersRef.current[q.id]))?.id ?? qs[0].id]?.focus(), 0);
  }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const abandon = async () => {
    if (!(await confirm({ title: "테스트를 포기할까요?", description: "답안은 채점되지 않고 학습 기록에 반영되지 않습니다.", confirmLabel: "포기", destructive: true }))) return;
    try {
      await api.post(`/api/tests/${test.id}/abandon`);
      submitted.current = true;
      clearLocalDraft(test.id);
      qc.invalidateQueries({ queryKey: ["tests"] });
      navigate("/tests");
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const partA = qs.filter((q) => q.part === "A");
  const partB = qs.filter((q) => q.part === "B");

  const row = (q: Question, i: number) => {
    const v = answers[q.id] ?? "";
    const miss = showMissing && !isAnswered(v);
    return (
      <div key={q.id} className={cn("grid grid-cols-[2.5rem_1fr_minmax(12rem,20rem)] items-center gap-3 border-b border-border py-2 last:border-0", miss && "bg-warning-soft/60")}>
        <span className="text-right tabular text-muted-foreground">{i + 1}.</span>
        <div className="min-w-0">
          <span className={cn(q.direction === "en_ko" ? "text-[15px] font-semibold" : "text-[14.5px]")}>{q.prompt}</span>
          {q.prompt_detail && <span className="ml-2 text-xs text-muted-foreground">{q.prompt_detail}</span>}
          {miss && (
            <Badge variant="warning" className="ml-2">
              미응답
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <Input
            ref={(el) => {
              inputs.current[q.id] = el;
            }}
            aria-label={`${i + 1}번 답안`}
            data-testid={`answer-${i + 1}`}
            value={v}
            onChange={(e) => setAnswer(q.id, e.target.value)}
            onKeyDown={(e) => onEnter(e, i)}
            onFocus={() => setIdx(i)}
            placeholder={q.direction === "en_ko" ? "한국어 뜻" : "영어 단어"}
            autoComplete="off"
            spellCheck={false}
            lang={q.direction === "en_ko" ? "ko" : "en"}
            className={cn(isDontKnow(v) && "text-muted-foreground")}
          />
          {isDontKnow(v) && <span className="shrink-0 text-xs text-muted-foreground">모름</span>}
        </div>
      </div>
    );
  };

  const q = qs[idx];

  return (
    <div className="mx-auto max-w-3xl">
      {dialog}
      <div className="sticky top-0 z-10 -mx-2 mb-5 border-b border-border bg-background/95 px-2 pb-3 pt-1 backdrop-blur">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-lg font-semibold">테스트 #{test.id}</h1>
            <p className="text-[13px] text-muted-foreground">
              {test.scope_label} · {qs.length}문항
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Segmented
              ariaLabel="응시 방식"
              value={mode}
              onChange={(m) => {
                setMode(m);
                flush({ mode: m });
              }}
              options={[
                { value: "batch", label: "일괄" },
                { value: "focus", label: "집중" },
              ]}
            />
            <span className={cn("inline-flex items-center gap-1 tabular text-sm", remaining != null && remaining < 60 && "text-danger")} title="소요 시간">
              <Clock className="size-4" />
              {remaining != null ? `남은 ${formatClock(remaining)}` : formatClock(elapsed)}
            </span>
          </div>
        </div>
        <div className="mt-3 flex items-center gap-3">
          <Progress value={(answeredCount / qs.length) * 100} label="응답 진행률" />
          <span className="shrink-0 tabular text-xs text-muted-foreground" data-testid="answered-count">
            {answeredCount}/{qs.length}
          </span>
          <span className="shrink-0 text-xs text-muted-foreground" aria-live="polite">
            {saveState === "saving" ? "저장 중…" : saveState === "error" ? "서버 저장 실패 (로컬에 보관됨)" : "자동 저장됨"}
          </span>
        </div>
      </div>

      {mode === "batch" ? (
        <div className="space-y-6">
          {partA.length > 0 && (
            <section>
              <h2 className="mb-1 text-sm font-semibold">Part A. 영어 → 한국어</h2>
              <div>{partA.map((q) => row(q, qs.indexOf(q)))}</div>
            </section>
          )}
          {partB.length > 0 && (
            <section>
              <h2 className="mb-1 text-sm font-semibold">Part B. 한국어 → 영어</h2>
              <div>{partB.map((q) => row(q, qs.indexOf(q)))}</div>
            </section>
          )}
        </div>
      ) : (
        q && (
          <div className="space-y-5">
            <div className="rounded-md border border-border px-6 py-8 text-center">
              <p className="mb-2 text-xs text-muted-foreground">
                {idx + 1} / {qs.length} · {DIRECTION_LABEL[q.direction]}
              </p>
              <p className={cn("mb-1", q.direction === "en_ko" ? "text-2xl font-semibold" : "text-xl")}>{q.prompt}</p>
              {q.prompt_detail && <p className="mb-4 text-[13px] text-muted-foreground">{q.prompt_detail}</p>}
              <div className="mx-auto mt-4 max-w-sm">
                <Input
                  ref={(el) => {
                    inputs.current[q.id] = el;
                  }}
                  aria-label={`${idx + 1}번 답안`}
                  data-testid={`answer-${idx + 1}`}
                  className="h-11 text-center text-base"
                  value={answers[q.id] ?? ""}
                  onChange={(e) => setAnswer(q.id, e.target.value)}
                  onKeyDown={(e) => onEnter(e, idx)}
                  placeholder={q.direction === "en_ko" ? "한국어 뜻 (모르면 ?)" : "영어 단어 (모르면 ?)"}
                  autoComplete="off"
                  spellCheck={false}
                />
              </div>
            </div>
            <div className="flex items-center justify-between">
              <Button variant="outline" onClick={() => goto(idx - 1)} disabled={idx === 0}>
                <ChevronLeft /> 이전
              </Button>
              <Button variant="outline" onClick={() => (idx < qs.length - 1 ? goto(idx + 1) : openSubmit())}>
                {idx < qs.length - 1 ? (
                  <>
                    다음 <ChevronRight />
                  </>
                ) : (
                  "제출 확인"
                )}
              </Button>
            </div>
            <div className="flex flex-wrap gap-1">
              {qs.map((x, i) => (
                <button
                  key={x.id}
                  onClick={() => goto(i)}
                  aria-label={`${i + 1}번 문항으로 이동${isAnswered(answers[x.id]) ? " (응답함)" : " (미응답)"}`}
                  className={cn(
                    "size-7 rounded border text-xs tabular",
                    i === idx ? "border-primary bg-primary text-white" : isAnswered(answers[x.id]) ? "border-border bg-muted" : "border-dashed border-input text-muted-foreground",
                  )}
                >
                  {i + 1}
                </button>
              ))}
            </div>
          </div>
        )
      )}

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Keyboard className="size-3.5" /> Tab/Enter 다음 칸 · Ctrl+Enter 제출 · 모르면 <kbd className="rounded border border-border px-1">?</kbd> 입력
        </p>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={abandon}>
            포기
          </Button>
          <Button onClick={openSubmit} disabled={submit.isPending}>
            <Send /> 제출
          </Button>
        </div>
      </div>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent title="답안을 제출할까요?">
          <div className="space-y-2 text-sm">
            <p>
              응답 {answeredCount}/{qs.length}문항
            </p>
            {missing.length > 0 ? (
              <p className="flex items-start gap-1.5 text-warning">
                <CircleHelp className="mt-0.5 size-4 shrink-0" />
                미응답 {missing.length}문항({missing.slice(0, 10).map((m) => qs.indexOf(m) + 1).join(", ")}
                {missing.length > 10 ? " …" : ""})은 '모름'으로 채점됩니다.
              </p>
            ) : (
              <p className="text-muted-foreground">모든 문항에 답했습니다.</p>
            )}
            <p className="text-muted-foreground">제출 후에는 답안을 수정할 수 없으며, 채점 결과만 수동으로 조정할 수 있습니다.</p>
          </div>
          <DialogFooter>
            {missing.length > 0 && (
              <Button
                variant="outline"
                onClick={() => {
                  setConfirmOpen(false);
                  const i = qs.indexOf(missing[0]);
                  if (mode === "focus") goto(i);
                  else setTimeout(() => inputs.current[missing[0].id]?.focus(), 50);
                }}
              >
                미응답 문항으로
              </Button>
            )}
            <Button
              autoFocus
              disabled={submit.isPending}
              onClick={() => {
                setConfirmOpen(false);
                submit.mutate();
              }}
            >
              제출하고 채점
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
