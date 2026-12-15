import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Play, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import { z } from "zod";
import { useConfirm } from "@/components/ConfirmDialog";
import { ErrorState, Loading, PageHeader } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Checkbox, Field, Input, Select } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { useSettings } from "@/hooks/useSettings";
import { ApiError, api, errorMessage } from "@/services/api";
import type { Scope, ScopeType, StudySetInfo, TestConfig, TestSession, TestSessionBrief, WordsMeta } from "@/types";
import { formatDate, formatDuration, scopeFromParams, scopeToParams } from "@/utils";

const SCOPE_OPTIONS: { value: Exclude<ScopeType, "ids" | "session">; label: string }[] = [
  { value: "study_set", label: "현재 학습 묶음" },
  { value: "day", label: "특정 DAY" },
  { value: "category", label: "특정 주제" },
  { value: "today", label: "오늘 학습한 어휘" },
  { value: "all_studied", label: "지금까지 학습한 전체 어휘" },
  { value: "review_due", label: "복습 예정 어휘" },
  { value: "wrong", label: "오답 어휘" },
  { value: "weak", label: "취약 어휘" },
  { value: "range", label: "사용자 지정 번호 범위" },
];
const COUNTS = [10, 20, 30, 50, 100];

const configSchema = z.object({
  count: z.number().int().min(1, "문항 수는 1 이상이어야 합니다").max(500, "최대 500문항"),
  en_ko_ratio: z.number().min(0).max(100),
  time_limit_minutes: z.number().int().min(1).max(300).nullable(),
});

export function TestSetupPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { settings, loaded } = useSettings();
  const { confirm, dialog } = useConfirm();
  const sets = useQuery({ queryKey: ["study-sets"], queryFn: () => api.get<{ items: StudySetInfo[] }>("/api/study-sets") });
  const meta = useQuery({ queryKey: ["words-meta"], queryFn: () => api.get<WordsMeta>("/api/words/meta") });
  const tests = useQuery({ queryKey: ["tests", "all"], queryFn: () => api.get<{ items: TestSessionBrief[] }>("/api/tests", { limit: 30 }) });

  const initialScope = scopeFromParams(params);
  const [scope, setScope] = useState<Scope | null>(initialScope);
  const [countMode, setCountMode] = useState<string>("20");
  const [customCount, setCustomCount] = useState("");
  const [cfg, setCfg] = useState<Omit<TestConfig, "scope" | "count">>({
    direction: "mixed",
    en_ko_ratio: 50,
    prioritize_weak: false,
    prioritize_recent_wrong: false,
    exclude_mastered: false,
    shuffle: true,
    time_limit_minutes: null,
    first_letter_hint: false,
    require_all_meanings: false,
    mode: "batch",
  });
  const [useTimer, setUseTimer] = useState(false);
  const [timerMin, setTimerMin] = useState("15");
  const [notEnough, setNotEnough] = useState<number | null>(null);

  // defaults from settings
  useEffect(() => {
    if (!loaded) return;
    setCfg((c) => ({ ...c, en_ko_ratio: settings.en_ko_ratio }));
    const n = settings.default_question_count;
    if (COUNTS.includes(n)) setCountMode(String(n));
    else {
      setCountMode("custom");
      setCustomCount(String(n));
    }
  }, [loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // default scope: first unfinished study set
  useEffect(() => {
    if (scope || !sets.data) return;
    const s = sets.data.items.find((x) => !x.completed) ?? sets.data.items[0];
    setScope(s ? { type: "study_set", day: s.day, set_index: s.set_index } : { type: "all_studied" });
  }, [sets.data, scope]);

  const available = useQuery({
    queryKey: ["scope-count", scope],
    queryFn: () => api.get<{ items: unknown[] }>("/api/study/words", scopeToParams(scope!)),
    enabled: !!scope && scopeReady(scope),
    select: (d) => d.items.length,
  });

  const count = countMode === "custom" ? Number(customCount) : Number(countMode);
  const days = useMemo(() => [...new Set((sets.data?.items ?? []).map((s) => s.day))], [sets.data]);

  const create = useMutation({
    mutationFn: (body: { config: TestConfig }) => api.post<TestSession>("/api/tests", body),
    onSuccess: (t) => {
      qc.invalidateQueries({ queryKey: ["tests"] });
      navigate(`/tests/${t.id}`);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === "NOT_ENOUGH_WORDS") {
        setNotEnough((e.details as { available: number }).available);
      } else toast.error(errorMessage(e));
    },
  });

  const start = (overrideCount?: number) => {
    if (!scope) return;
    const parsed = configSchema.safeParse({
      count: overrideCount ?? count,
      en_ko_ratio: cfg.en_ko_ratio,
      time_limit_minutes: useTimer ? Number(timerMin) : null,
    });
    if (!parsed.success) return toast.error(parsed.error.issues[0].message);
    setNotEnough(null);
    if (overrideCount) {
      setCountMode("custom");
      setCustomCount(String(overrideCount));
    }
    create.mutate({ config: { ...cfg, scope, count: parsed.data.count, time_limit_minutes: parsed.data.time_limit_minutes } });
  };

  const abandon = useMutation({
    mutationFn: (id: number) => api.post(`/api/tests/${id}/abandon`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["tests"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("테스트를 포기 처리했습니다. 학습 기록에 반영되지 않습니다.");
    },
  });

  const inProgress = (tests.data?.items ?? []).filter((t) => t.status === "in_progress");
  const submitted = (tests.data?.items ?? []).filter((t) => t.status === "submitted");

  if (sets.isLoading || meta.isLoading) return <Loading />;
  if (sets.error) return <ErrorState error={sets.error} onRetry={() => sets.refetch()} />;

  return (
    <>
      <PageHeader title="어휘 테스트" description="출제 범위와 방식을 정하고 주관식 테스트를 시작합니다. 시험이 시작되면 문항과 순서가 고정됩니다." />
      {dialog}
      {inProgress.length > 0 && (
        <Card className="mb-5 border-primary/40">
          <CardHeader title="진행 중인 테스트" description="중단한 테스트를 이어서 응시할 수 있습니다." />
          <CardContent className="space-y-1.5">
            {inProgress.map((t) => (
              <div key={t.id} className="flex items-center justify-between gap-2 rounded border border-border px-3 py-2 text-sm">
                <span>
                  #{t.id} {t.scope_label} · {t.answered}/{t.total_questions} 응답 · {formatDuration(t.elapsed_seconds)}
                </span>
                <span className="flex gap-1.5">
                  <Button size="sm" asChild>
                    <Link to={`/tests/${t.id}`}>
                      <Play /> 이어서 응시
                    </Link>
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      if (await confirm({ title: "테스트를 포기할까요?", description: "입력한 답안은 채점되지 않고 학습 기록에도 반영되지 않습니다.", confirmLabel: "포기", destructive: true }))
                        abandon.mutate(t.id);
                    }}
                  >
                    <Trash2 /> 포기
                  </Button>
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <Card>
          <CardContent className="space-y-6 pt-4">
            {/* scope */}
            <section className="space-y-3">
              <h2 className="text-sm font-semibold">출제 범위</h2>
              <div className="flex flex-wrap gap-2">
                <Select
                  aria-label="출제 범위"
                  className="w-64"
                  value={scope?.type === "ids" ? "ids" : (scope?.type ?? "")}
                  onChange={(e) => {
                    const t = e.target.value as ScopeType;
                    const first = sets.data?.items.find((x) => !x.completed) ?? sets.data?.items[0];
                    setNotEnough(null);
                    if (t === "study_set") setScope({ type: t, day: first?.day ?? 1, set_index: first?.set_index ?? 1 });
                    else if (t === "day") setScope({ type: t, day: first?.day ?? days[0] ?? 1 });
                    else if (t === "category") setScope({ type: t, category: meta.data?.categories[0] ?? "" });
                    else if (t === "range") setScope({ type: t, start: meta.data?.number_min ?? 1, end: Math.min((meta.data?.number_min ?? 1) + 49, meta.data?.number_max ?? 1) });
                    else setScope({ type: t });
                  }}
                >
                  {scope?.type === "ids" && <option value="ids">선택한 어휘 {scope.word_ids?.length}개</option>}
                  {SCOPE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
                {(scope?.type === "study_set" || scope?.type === "day") && (
                  <Select aria-label="DAY" className="w-28" value={scope.day} onChange={(e) => setScope({ ...scope, day: Number(e.target.value), set_index: 1 })}>
                    {days.map((d) => (
                      <option key={d} value={d}>
                        DAY {d}
                      </option>
                    ))}
                  </Select>
                )}
                {scope?.type === "study_set" && (
                  <Select aria-label="묶음" className="w-36" value={scope.set_index} onChange={(e) => setScope({ ...scope, set_index: Number(e.target.value) })}>
                    {(sets.data?.items ?? [])
                      .filter((s) => s.day === scope.day)
                      .map((s) => (
                        <option key={s.set_index} value={s.set_index}>
                          묶음 {s.set_index} ({s.word_count})
                        </option>
                      ))}
                  </Select>
                )}
                {scope?.type === "category" && (
                  <Select aria-label="주제" className="w-56" value={scope.category} onChange={(e) => setScope({ ...scope, category: e.target.value })}>
                    {(meta.data?.categories ?? []).map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </Select>
                )}
                {scope?.type === "range" && (
                  <span className="flex items-center gap-1.5">
                    <Input aria-label="시작 번호" type="number" className="w-24" value={scope.start ?? ""} onChange={(e) => setScope({ ...scope, start: Number(e.target.value) })} />
                    ~
                    <Input aria-label="끝 번호" type="number" className="w-24" value={scope.end ?? ""} onChange={(e) => setScope({ ...scope, end: Number(e.target.value) })} />
                  </span>
                )}
              </div>
              <p className="text-[13px] text-muted-foreground" data-testid="available-count">
                {available.isFetching ? "출제 가능 어휘 확인 중…" : available.data != null ? `출제 가능 어휘 ${available.data}개` : ""}
                {cfg.exclude_mastered && available.data != null && " (숙달 어휘 제외 전)"}
              </p>
            </section>

            {/* count */}
            <section className="space-y-3">
              <h2 className="text-sm font-semibold">문항 수</h2>
              <div className="flex flex-wrap items-center gap-2">
                <Segmented
                  ariaLabel="문항 수"
                  value={countMode}
                  onChange={(v) => {
                    setCountMode(v);
                    setNotEnough(null);
                  }}
                  options={[...COUNTS.map((n) => ({ value: String(n), label: `${n}` })), { value: "custom", label: "직접 입력" }]}
                />
                {countMode === "custom" && (
                  <Input aria-label="문항 수 직접 입력" type="number" min={1} max={500} className="w-24" value={customCount} onChange={(e) => setCustomCount(e.target.value)} />
                )}
              </div>
              {notEnough != null && (
                <div className="flex flex-wrap items-center gap-2 rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-[13px] text-warning" role="alert">
                  {notEnough === 0 ? "선택한 범위에 출제 가능한 어휘가 없습니다. 범위를 바꿔 주세요." : `선택한 범위에서 출제 가능한 어휘는 ${notEnough}개입니다.`}
                  {notEnough > 0 && (
                    <Button size="xs" variant="outline" onClick={() => start(notEnough)}>
                      {notEnough}문항으로 조정하여 시작
                    </Button>
                  )}
                </div>
              )}
            </section>

            {/* type */}
            <section className="space-y-3">
              <h2 className="text-sm font-semibold">출제 유형</h2>
              <Segmented
                ariaLabel="출제 유형"
                value={cfg.direction}
                onChange={(v) => setCfg({ ...cfg, direction: v })}
                options={[
                  { value: "mixed", label: "영한·한영 혼합" },
                  { value: "en_ko", label: "영어 → 한국어" },
                  { value: "ko_en", label: "한국어 → 영어" },
                ]}
              />
              {cfg.direction === "mixed" && (
                <div className="flex items-center gap-3 text-[13px]">
                  <span className="w-36 whitespace-nowrap text-muted-foreground">영한 {cfg.en_ko_ratio}% · 한영 {100 - cfg.en_ko_ratio}%</span>
                  <input
                    aria-label="영한 비율"
                    type="range"
                    min={0}
                    max={100}
                    step={10}
                    value={cfg.en_ko_ratio}
                    onChange={(e) => setCfg({ ...cfg, en_ko_ratio: Number(e.target.value) })}
                    className="w-56 accent-[var(--primary)]"
                  />
                </div>
              )}
            </section>

            {/* options */}
            <section className="space-y-3">
              <h2 className="text-sm font-semibold">추가 설정</h2>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <Checkbox label="취약 어휘 우선 출제" checked={cfg.prioritize_weak} onChange={(e) => setCfg({ ...cfg, prioritize_weak: e.target.checked })} />
                <Checkbox label="최근 오답 우선 출제" checked={cfg.prioritize_recent_wrong} onChange={(e) => setCfg({ ...cfg, prioritize_recent_wrong: e.target.checked })} />
                <Checkbox label="숙달 어휘 제외" checked={cfg.exclude_mastered} onChange={(e) => setCfg({ ...cfg, exclude_mastered: e.target.checked })} />
                <Checkbox label="무작위 순서" checked={cfg.shuffle} onChange={(e) => setCfg({ ...cfg, shuffle: e.target.checked })} />
                <Checkbox label="한영 문제 첫 글자 힌트" checked={cfg.first_letter_hint} onChange={(e) => setCfg({ ...cfg, first_letter_hint: e.target.checked })} />
                <Checkbox label="영한 문제는 모든 뜻을 써야 정답" checked={cfg.require_all_meanings} onChange={(e) => setCfg({ ...cfg, require_all_meanings: e.target.checked })} />
                <span className="flex items-center gap-2">
                  <Checkbox label="제한 시간" checked={useTimer} onChange={(e) => setUseTimer(e.target.checked)} />
                  {useTimer && (
                    <>
                      <Input aria-label="제한 시간(분)" type="number" min={1} max={300} className="h-8 w-20" value={timerMin} onChange={(e) => setTimerMin(e.target.value)} />
                      <span className="text-[13px] text-muted-foreground">분</span>
                    </>
                  )}
                </span>
              </div>
              <Field label="응시 방식">
                <Segmented
                  ariaLabel="응시 방식"
                  value={cfg.mode}
                  onChange={(v) => setCfg({ ...cfg, mode: v })}
                  options={[
                    { value: "batch", label: "전체 문항 일괄 응시" },
                    { value: "focus", label: "한 문항씩 (집중 모드)" },
                  ]}
                />
              </Field>
            </section>

            <div className="flex justify-end border-t border-border pt-4">
              <Button size="lg" onClick={() => start()} disabled={!scope || !scopeReady(scope) || create.isPending}>
                <Play /> 테스트 시작
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card className="h-fit">
          <CardHeader title="최근 테스트" />
          <CardContent>
            {submitted.length === 0 ? (
              <p className="text-[13px] text-muted-foreground">아직 제출한 테스트가 없습니다.</p>
            ) : (
              <ul className="divide-y divide-border text-[13px]">
                {submitted.slice(0, 12).map((t) => (
                  <li key={t.id}>
                    <Link to={`/tests/${t.id}`} className="flex items-center justify-between gap-2 py-2 hover:text-primary">
                      <span className="truncate">
                        <span className="text-muted-foreground">{formatDate(t.submitted_date)}</span> {t.scope_label}
                      </span>
                      <span className="tabular font-medium">{t.score}점</span>
                    </Link>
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

function scopeReady(s: Scope) {
  if (s.type === "study_set") return s.day != null && s.set_index != null;
  if (s.type === "day") return s.day != null;
  if (s.type === "category") return !!s.category;
  if (s.type === "range") return !!s.start && !!s.end && s.start <= s.end;
  return true;
}
