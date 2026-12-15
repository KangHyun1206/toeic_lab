import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, BookOpen, CircleCheck, Lightbulb, Plus, RotateCcw } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { NeedsReviewBadge, ReviewBadge, Stat, VERDICT_META, VerdictBadge } from "@/components/status";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { api, errorMessage } from "@/services/api";
import type { Question, TestSession, Verdict } from "@/types";
import { cn, DIRECTION_LABEL, formatDuration, pct } from "@/utils";

type Filter = "all" | "wrong" | "review";

export function TestResult({ test }: { test: TestSession }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const r = test.result!;
  const [filter, setFilter] = useState<Filter>("all");

  const invalidate = () => ["tests", "dashboard", "reviews", "statistics", "study-words", "words", "word"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));

  const regrade = useMutation({
    mutationFn: (v: { id: number; verdict: Verdict; accept_answer?: boolean }) =>
      api.patch<TestSession & { registered: string | null }>(`/api/test-answers/${v.id}`, { verdict: v.verdict, accept_answer: !!v.accept_answer }),
    onSuccess: (res, v) => {
      qc.setQueryData(["test", test.id], res);
      invalidate();
      if (v.accept_answer) toast.success(res.registered ? `'${res.registered}'을(를) 허용 답안으로 등록했습니다.` : "이미 허용된 답안입니다.");
      else toast.success(`채점을 '${VERDICT_META[v.verdict].label}'(으)로 변경했습니다. 점수와 숙련도를 다시 계산했습니다.`);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const retest = useMutation({
    mutationFn: (body: object) => api.post<TestSession>("/api/tests", body),
    onSuccess: (t) => {
      qc.invalidateQueries({ queryKey: ["tests"] });
      navigate(`/tests/${t.id}`);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const retestSession = (verdicts?: Verdict[]) => {
    const n = verdicts ? test.questions.filter((q) => q.verdict && verdicts.includes(q.verdict)).length : test.questions.length;
    if (!n) return toast.info("해당하는 문항이 없습니다.");
    retest.mutate({ config: { ...test.config, scope: { type: "session", session_id: test.id, verdicts }, count: n, time_limit_minutes: null } });
  };

  const wrongQs = test.questions.filter((q) => q.verdict && q.verdict !== "correct");
  const shown = test.questions.filter((q) =>
    filter === "all" ? true : filter === "wrong" ? q.verdict !== "correct" : q.needs_review || q.verdict_source === "manual",
  );
  const c = r.counts;

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">테스트 #{test.id} 결과</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {test.scope_label} · {test.questions.length}문항 · 소요 {formatDuration(r.elapsed_seconds)}
            {test.parent_id && ` · 테스트 #${test.parent_id}의 재시험`}
          </p>
        </div>
      </div>

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        <Stat label="점수 (100점 만점)" value={r.score} tone={r.score >= 90 ? "success" : r.score < 70 ? "danger" : "warning"} />
        <Stat label="정답률" value={pct(r.accuracy)} sub="부분 정답 제외" />
        <Stat label="정답" value={c.correct} tone="success" />
        <Stat label="부분 정답" value={c.partial} tone="warning" />
        <Stat label="오답" value={c.wrong} tone="danger" />
        <Stat label="모름" value={c.dont_know} />
        <Stat label="소요 시간" value={formatDuration(r.elapsed_seconds)} />
      </div>

      <div className="mb-5 grid gap-4 lg:grid-cols-[1fr_1fr]">
        <Card>
          <CardHeader title="학습 권고" />
          <CardContent className="space-y-2 text-sm">
            <p className="flex items-start gap-2">
              <Lightbulb className="mt-0.5 size-4 shrink-0 text-primary" />
              {r.recommendation.text}
            </p>
            {r.recommendation.notes.map((n, i) => (
              <p key={i} className="pl-6 text-[13px] text-muted-foreground">
                {n}
              </p>
            ))}
            {r.needs_review_count > 0 && (
              <p className="pl-6 text-[13px] text-warning">자동 채점이 확실하지 않은 답안 {r.needs_review_count}개가 있습니다. '검토 필요' 문항을 확인하세요.</p>
            )}
            <div className="flex flex-wrap gap-2 pt-2">
              <Button size="sm" variant="outline" onClick={() => retestSession()} disabled={retest.isPending}>
                <RotateCcw /> 전체 다시 시험
              </Button>
              <Button size="sm" variant={r.recommendation.code === "retest_wrong" ? "default" : "outline"} onClick={() => retestSession(["wrong", "dont_know"])} disabled={retest.isPending || !(c.wrong + c.dont_know)}>
                오답만 재시험 ({c.wrong + c.dont_know})
              </Button>
              <Button size="sm" variant="outline" onClick={() => retestSession(["wrong", "dont_know", "partial"])} disabled={retest.isPending || !(c.wrong + c.dont_know + c.partial)}>
                부분 정답 포함 재시험 ({c.wrong + c.dont_know + c.partial})
              </Button>
              <Button size="sm" variant="outline" onClick={() => retest.mutate({ from_session_id: test.id })} disabled={retest.isPending || test.config.scope.type === "session"} title={test.config.scope.type === "session" ? "재시험은 같은 문항 범위만 다시 볼 수 있습니다" : undefined}>
                <Plus /> 같은 범위 새 문제
              </Button>
              <Button size="sm" variant={r.recommendation.code === "restudy" ? "default" : "outline"} disabled={!wrongQs.length} onClick={() => navigate(`/study?type=ids&ids=${[...new Set(wrongQs.map((q) => q.word_id))].join(",")}`)}>
                <BookOpen /> 오답 어휘 학습
              </Button>
              {r.next_study_set && (
                <Button size="sm" variant={r.recommendation.code.startsWith("next") ? "default" : "outline"} onClick={() => navigate(`/study?type=study_set&day=${r.next_study_set!.day}&set_index=${r.next_study_set!.set_index}`)}>
                  다음 학습 범위 (DAY {r.next_study_set.day} - {r.next_study_set.set_index}) <ArrowRight />
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="세부 정답률" description="부분 정답은 0.5점으로 계산" />
          <CardContent>
            <table className="w-full text-[13px]">
              <tbody>
                {(["en_ko", "ko_en"] as const).map((d) => (
                  <tr key={d} className="border-b border-border">
                    <td className="py-1.5 text-muted-foreground">{DIRECTION_LABEL[d]}</td>
                    <td className="py-1.5 text-right tabular">{r.by_direction[d].total ? `${pct(r.by_direction[d].rate)} (${r.by_direction[d].correct}/${r.by_direction[d].total})` : "—"}</td>
                  </tr>
                ))}
                {r.by_category.map((x) => (
                  <tr key={x.category} className="border-b border-border last:border-0">
                    <td className="py-1.5 text-muted-foreground">주제: {x.category}</td>
                    <td className="py-1.5 text-right tabular">
                      {pct(x.rate)} ({x.correct}/{x.total})
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      </div>

      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-sm font-semibold">문항별 결과</h2>
        <Segmented<Filter>
          ariaLabel="문항 필터"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: `전체 ${test.questions.length}` },
            { value: "wrong", label: `틀린 문항 ${wrongQs.length}` },
            { value: "review", label: `검토·수정 ${test.questions.filter((q) => q.needs_review || q.verdict_source === "manual").length}` },
          ]}
        />
      </div>
      <div className="overflow-x-auto rounded-md border border-border">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="bg-surface text-left text-xs text-muted-foreground">
              <th className="h-9 w-10 border-b border-border px-3 font-medium">#</th>
              <th className="h-9 border-b border-border px-3 font-medium">문제</th>
              <th className="h-9 border-b border-border px-3 font-medium">제출 답안</th>
              <th className="h-9 border-b border-border px-3 font-medium">정답</th>
              <th className="h-9 border-b border-border px-3 font-medium">판정</th>
              <th className="h-9 border-b border-border px-3 font-medium">복습 여부</th>
              <th className="h-9 w-56 border-b border-border px-3 font-medium">채점 수정</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((q) => (
              <ResultRow key={q.id} q={q} n={test.questions.indexOf(q) + 1} review={r.review_flags[String(q.id)]} busy={regrade.isPending} onRegrade={(verdict, accept) => regrade.mutate({ id: q.id, verdict, accept_answer: accept })} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ResultRow({ q, n, review, busy, onRegrade }: { q: Question; n: number; review: boolean; busy: boolean; onRegrade: (v: Verdict, accept?: boolean) => void }) {
  const answered = !!q.user_answer?.trim() && q.user_answer.trim() !== "?";
  return (
    <tr className={cn("border-b border-border align-top last:border-0", q.verdict === "wrong" && "bg-danger-soft/40", q.needs_review && "bg-warning-soft/40")} data-testid="result-row">
      <td className="px-3 py-2 tabular text-muted-foreground">{n}</td>
      <td className="px-3 py-2">
        <div className={q.direction === "en_ko" ? "font-semibold" : ""}>{q.prompt}</div>
        <div className="text-xs text-muted-foreground">
          {DIRECTION_LABEL[q.direction]}
          {q.prompt_detail && ` · ${q.prompt_detail}`}
        </div>
      </td>
      <td className="px-3 py-2">{q.user_answer?.trim() ? q.user_answer : <span className="text-muted-foreground">(미입력)</span>}</td>
      <td className="px-3 py-2">{q.expected}</td>
      <td className="px-3 py-2">
        <div className="flex flex-wrap items-center gap-1">
          <VerdictBadge verdict={q.verdict} />
          {q.needs_review && <NeedsReviewBadge />}
          {q.verdict_source === "manual" && <span className="text-xs text-muted-foreground">수동 수정</span>}
        </div>
        {q.note && <p className="mt-1 text-xs text-muted-foreground">{q.note}</p>}
      </td>
      <td className="px-3 py-2">{review ? <ReviewBadge label="복습 등록" /> : <span className="text-xs text-muted-foreground">—</span>}</td>
      <td className="px-3 py-2">
        <div className="flex flex-col gap-1">
          <Select aria-label={`${n}번 판정 변경`} className="h-8 text-[13px]" value={q.verdict ?? ""} disabled={busy} onChange={(e) => onRegrade(e.target.value as Verdict)}>
            {(Object.keys(VERDICT_META) as Verdict[]).map((v) => (
              <option key={v} value={v}>
                {VERDICT_META[v].label}
              </option>
            ))}
          </Select>
          {answered && q.verdict !== "correct" && (
            <Button size="xs" variant="ghost" className="justify-start text-primary" disabled={busy} onClick={() => onRegrade("correct", true)}>
              <CircleCheck /> 정답 처리 + 허용 답안 등록
            </Button>
          )}
        </div>
      </td>
    </tr>
  );
}
