import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, BookOpen, Check, Database, Flame, Play, RotateCcw, Upload } from "lucide-react";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";
import { EmptyState, ErrorState, Loading, PageHeader } from "@/components/states";
import { Stat } from "@/components/status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { api, errorMessage } from "@/services/api";
import type { Dashboard } from "@/types";
import { formatDate, formatDuration, pct, scopeLabel, scopeToParams } from "@/utils";

export function DashboardPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ["dashboard"], queryFn: () => api.get<Dashboard>("/api/dashboard") });
  const loadSample = useMutation({
    mutationFn: () => api.post<{ created: number }>("/api/sample/load"),
    onSuccess: (r) => {
      toast.success(`예시 데이터 ${r.created}개를 불러왔습니다.`);
      qc.invalidateQueries();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data!;

  if (d.registered_words === 0)
    return (
      <>
        <PageHeader title="대시보드" />
        <EmptyState
          icon={<Database />}
          title="아직 등록된 어휘가 없습니다"
          description="실제 학습용 어휘 파일(JSON·CSV·Markdown 표)을 가져오거나, 기능을 먼저 확인하려면 예시 데이터 40개(DAY 1~2)를 불러오세요. 예시 데이터는 설정에서 언제든 삭제할 수 있습니다."
          action={
            <>
              <Button asChild>
                <Link to="/words?tab=import">
                  <Upload /> 어휘 가져오기
                </Link>
              </Button>
              <Button variant="outline" onClick={() => loadSample.mutate()} disabled={loadSample.isPending}>
                예시 데이터 불러오기
              </Button>
            </>
          }
        />
      </>
    );

  const goalPct = (d.today_new / d.daily_goal) * 100;
  const totalPct = (d.studied_words / d.target_words) * 100;
  const continueHref = d.position?.scope
    ? `/study?${new URLSearchParams(Object.entries(scopeToParams(d.position.scope)).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)]))}`
    : d.next_set
      ? `/study?type=study_set&day=${d.next_set.day}&set_index=${d.next_set.set_index}`
      : "/study";

  return (
    <>
      <PageHeader
        title="대시보드"
        description={`${formatDate(d.today)} · ${d.current_day != null ? `현재 DAY ${d.current_day}` : "모든 묶음 학습 완료"}`}
        actions={
          <>
            <Button variant="outline" onClick={() => navigate("/reviews?category=due")}>
              <RotateCcw /> 복습 시작하기 {d.due_count > 0 && <Badge variant="warning">{d.due_count}</Badge>}
            </Button>
            <Button onClick={() => navigate(continueHref)}>
              <Play /> 이어서 학습하기
            </Button>
          </>
        }
      />
      {d.sample_words > 0 && d.sample_words === d.registered_words && (
        <div className="mb-4 rounded-md border border-border bg-surface px-4 py-2.5 text-[13px] text-muted-foreground">
          현재 <b className="text-foreground">예시 데이터({d.sample_words}개)</b>만 등록되어 있습니다. 실제 학습용 어휘는 <Link className="text-primary hover:underline" to="/words?tab=import">전체 단어장 → 가져오기</Link>에서 등록하세요.
        </div>
      )}
      {d.in_progress_tests.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-md border border-primary/40 bg-primary-soft px-4 py-2.5 text-[13px]">
          <span>진행 중인 테스트가 있습니다:</span>
          {d.in_progress_tests.map((t) => (
            <Link key={t.id} to={`/tests/${t.id}`} className="font-medium text-primary hover:underline">
              #{t.id} {t.scope_label} ({t.answered}/{t.total_questions})
            </Link>
          ))}
        </div>
      )}

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="현재 학습 DAY" value={d.current_day != null ? `DAY ${d.current_day}` : "완료"} />
        <Stat label="오늘 신규 학습" value={`${d.today_new} / ${d.daily_goal}`} sub={<Progress value={goalPct} className="mt-1.5" label="오늘 목표 진행률" />} />
        <Stat label="오늘 복습할 단어" value={d.due_count} tone={d.due_count ? "warning" : undefined} sub="기한 초과 포함" />
        <Stat label="집중 복습 대상" value={d.focus_count} tone={d.focus_count ? "danger" : undefined} sub="취약·반복 오답" />
        <Stat label="최근 테스트 정답률" value={d.recent_accuracy != null ? `${d.recent_accuracy}점` : "—"} sub={d.recent_avg != null ? `최근 5회 평균 ${d.recent_avg}점` : "테스트 기록 없음"} />
        <Stat
          label="연속 학습일"
          value={
            <span className="inline-flex items-center gap-1">
              <Flame className="size-4 text-warning" />
              {d.streak}일
            </span>
          }
        />
      </div>

      <Card className="mb-5">
        <CardContent className="pt-4">
          <div className="mb-1.5 flex items-center justify-between text-[13px]">
            <span className="font-medium">전체 목표 진행률</span>
            <span className="tabular text-muted-foreground">
              학습 {d.studied_words.toLocaleString()} / 목표 {d.target_words.toLocaleString()}개 ({pct(totalPct)}) · 등록 {d.registered_words.toLocaleString()}개
            </span>
          </div>
          <Progress value={totalPct} label="전체 목표 진행률" />
        </CardContent>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader
            title={d.current_day != null ? `오늘의 학습 묶음 · DAY ${d.current_day}` : "오늘의 학습 묶음"}
            description={d.position?.scope ? `마지막 학습 위치: ${d.position.label ?? scopeLabel(d.position.scope)}` : undefined}
          />
          <CardContent>
            {d.today_sets.length === 0 ? (
              <p className="text-[13px] text-muted-foreground">DAY가 지정된 어휘가 없습니다. 주제별·번호 범위 학습을 이용하세요.</p>
            ) : (
              <ul className="divide-y divide-border">
                {d.today_sets.map((s) => (
                  <li key={s.set_index} className="flex items-center justify-between gap-3 py-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-sm">
                        {s.completed ? <Check className="size-4 text-success" aria-label="완료" /> : <BookOpen className="size-4 text-muted-foreground" />}
                        {s.title}
                        {s.completed && <span className="text-xs text-success">학습 완료</span>}
                      </div>
                      <Progress value={(s.studied_count / s.word_count) * 100} className="mt-1.5" tone={s.completed ? "success" : "primary"} label={`${s.title} 진행률`} />
                    </div>
                    <span className="tabular text-xs text-muted-foreground">
                      {s.studied_count}/{s.word_count}
                    </span>
                    <Button size="sm" variant={s.completed ? "ghost" : "outline"} asChild>
                      <Link to={`/study?type=study_set&day=${s.day}&set_index=${s.set_index}`}>
                        {s.completed ? "다시 보기" : "학습"} <ArrowRight />
                      </Link>
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader title="최근 학습 기록" />
          <CardContent>
            {d.recent_logs.length === 0 ? (
              <p className="text-[13px] text-muted-foreground">아직 학습 기록이 없습니다. 어휘 학습에서 '학습 완료'를 누르거나 테스트를 제출하면 기록됩니다.</p>
            ) : (
              <ul className="divide-y divide-border text-[13px]">
                {d.recent_logs.map((l, i) => (
                  <li key={i} className="flex items-center justify-between gap-2 py-2">
                    <span className="flex min-w-0 items-center gap-2">
                      <Badge variant={l.kind === "study" ? "primary" : "default"}>{l.kind === "study" ? "학습" : "테스트"}</Badge>
                      <span className="truncate">
                        {l.kind === "test" && l.ref_id ? (
                          <Link className="hover:text-primary hover:underline" to={`/tests/${l.ref_id}`}>
                            {l.detail}
                          </Link>
                        ) : (
                          l.detail
                        )}
                      </span>
                    </span>
                    <span className="shrink-0 tabular text-muted-foreground">
                      {l.kind === "study" ? `${l.word_count}개${l.new_word_count ? ` (신규 ${l.new_word_count})` : ""}` : `${l.word_count}문항`} · {formatDuration(l.duration_seconds)} · {formatDate(l.date)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
