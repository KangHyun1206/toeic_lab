import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Check, CircleCheck, Eye, Info, PencilLine, Repeat, Shuffle } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import { SpeakButton } from "@/components/SpeakButton";
import { EmptyState, ErrorState, Loading, PageHeader } from "@/components/states";
import { LevelMeter } from "@/components/status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import { useToggleReviewMark, WordDetailDialog } from "@/features/words/WordDetailDialog";
import { api, errorMessage } from "@/services/api";
import type { Scope, StudyPosition, StudySetInfo, WordBrief, WordsMeta } from "@/types";
import { cn, pad3, scopeFromParams, scopeKey, scopeLabel, scopeToParams, storage } from "@/utils";

interface StudyOptions {
  hideEn: boolean;
  hideKo: boolean;
  showPhonetic: boolean;
  showColl: boolean;
  shuffle: boolean;
  reviewOnly: boolean;
}
const DEFAULT_OPTS: StudyOptions = { hideEn: false, hideKo: false, showPhonetic: true, showColl: true, shuffle: false, reviewOnly: false };

type Mode = "set" | "day" | "category" | "range";
const modeOf = (s: Scope | null): Mode =>
  s?.type === "day" ? "day" : s?.type === "category" ? "category" : s?.type === "range" ? "range" : "set";

function seededShuffle<T>(arr: T[], seed: number): T[] {
  const a = [...arr];
  let s = seed;
  for (let i = a.length - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    const j = s % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function StudyPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const scope = scopeFromParams(params);
  const [opts, setOpts] = useState<StudyOptions>(() => ({ ...DEFAULT_OPTS, ...storage.get("toeiclab.study.options", {}) }));
  const setOpt = <K extends keyof StudyOptions>(k: K, v: StudyOptions[K]) =>
    setOpts((o) => {
      const n = { ...o, [k]: v };
      storage.set("toeiclab.study.options", n);
      return n;
    });

  const sets = useQuery({ queryKey: ["study-sets"], queryFn: () => api.get<{ items: StudySetInfo[] }>("/api/study-sets") });
  const meta = useQuery({ queryKey: ["words-meta"], queryFn: () => api.get<WordsMeta>("/api/words/meta") });

  // No scope in URL -> restore last position, else first unfinished set.
  useEffect(() => {
    if (scope || !sets.data) return;
    (async () => {
      const local = storage.get<StudyPosition | null>("toeiclab.study.position", null);
      let pos = local;
      if (!pos) {
        try {
          pos = (await api.get<{ position: StudyPosition | null }>("/api/study/position")).position;
        } catch {
          pos = null;
        }
      }
      if (pos?.scope) {
        setParams(clean(scopeToParams(pos.scope)), { replace: true });
        return;
      }
      const next = sets.data.items.find((s) => !s.completed) ?? sets.data.items[0];
      if (next) setParams({ type: "study_set", day: String(next.day), set_index: String(next.set_index) }, { replace: true });
    })();
  }, [scope, sets.data, setParams]);

  const words = useQuery({
    queryKey: ["study-words", scope && scopeKey(scope)],
    queryFn: () => api.get<{ items: WordBrief[]; label: string }>("/api/study/words", scopeToParams(scope!)),
    enabled: !!scope,
  });

  // per-scope persisted view state (revealed cells, shuffle seed, current row)
  const key = scope ? `toeiclab.study.view.${scopeKey(scope)}` : "";
  const [view, setView] = useState<{ revealed: string[]; seed: number; row: number }>({ revealed: [], seed: 1, row: 0 });
  useEffect(() => {
    if (key) setView(storage.get(key, { revealed: [], seed: Date.now() % 100000, row: 0 }));
  }, [key]);
  const updateView = (patch: Partial<typeof view>) =>
    setView((v) => {
      const n = { ...v, ...patch };
      storage.set(key, n);
      return n;
    });

  // save position (local + server)
  useEffect(() => {
    if (!scope) return;
    const pos: StudyPosition = { scope, label: scopeLabel(scope), index: view.row };
    storage.set("toeiclab.study.position", pos);
    const t = setTimeout(() => api.put("/api/study/position", pos).catch(() => undefined), 800);
    return () => clearTimeout(t);
  }, [key, view.row]); // eslint-disable-line react-hooks/exhaustive-deps

  // study timer for this scope
  const startedAt = useRef(Date.now());
  useEffect(() => {
    startedAt.current = Date.now();
  }, [key]);

  const items = useMemo(() => {
    let xs = words.data?.items ?? [];
    if (opts.reviewOnly) xs = xs.filter((w) => w.status.review_target || w.status.manual_review);
    if (opts.shuffle) xs = seededShuffle(xs, view.seed);
    return xs;
  }, [words.data, opts.reviewOnly, opts.shuffle, view.seed]);

  const revealed = new Set(view.revealed);
  const reveal = (id: string, row: number) => updateView({ revealed: [...view.revealed, id], row });
  const [detailId, setDetailId] = useState<number | null>(null);
  const mark = useToggleReviewMark();

  const complete = useMutation({
    mutationFn: () =>
      api.post<{ studied: number; new: number }>("/api/study/complete", {
        word_ids: (words.data?.items ?? []).map((w) => w.id),
        duration_seconds: Math.min(86400, Math.round((Date.now() - startedAt.current) / 1000)),
        scope_label: words.data?.label,
      }),
    onSuccess: (r) => {
      toast.success(`학습 완료: ${r.studied}개 (신규 ${r.new}개). 이어서 테스트로 확인해 보세요.`);
      startedAt.current = Date.now();
      ["study-words", "study-sets", "dashboard", "reviews", "statistics", "words"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const setsByDay = useMemo(() => {
    const m = new Map<number, StudySetInfo[]>();
    for (const s of sets.data?.items ?? []) m.set(s.day, [...(m.get(s.day) ?? []), s]);
    return m;
  }, [sets.data]);

  const mode = modeOf(scope);
  const goScope = (s: Scope) => setParams(clean(scopeToParams(s)));
  const [range, setRange] = useState({ start: "", end: "" });
  useEffect(() => {
    if (scope?.type === "range") setRange({ start: String(scope.start ?? ""), end: String(scope.end ?? "") });
  }, [scope?.type, scope?.start, scope?.end]);

  const currentSetIdx = (sets.data?.items ?? []).findIndex((s) => scope?.type === "study_set" && s.day === scope.day && s.set_index === scope.set_index);
  const nextSet = currentSetIdx >= 0 ? sets.data?.items[currentSetIdx + 1] : undefined;
  const allStudied = (words.data?.items ?? []).length > 0 && (words.data?.items ?? []).every((w) => w.status.first_studied_date);

  if (sets.isLoading) return <Loading />;
  if (sets.error) return <ErrorState error={sets.error} onRetry={() => sets.refetch()} />;
  if ((meta.data?.active_count ?? 1) === 0)
    return (
      <>
        <PageHeader title="어휘 학습" />
        <EmptyState
          icon={<BookOpen />}
          title="등록된 어휘가 없습니다"
          description="전체 단어장에서 어휘 데이터를 가져오거나, 대시보드에서 예시 데이터를 불러오세요."
          action={
            <Button asChild>
              <Link to="/words?tab=import">어휘 가져오기</Link>
            </Button>
          }
        />
      </>
    );

  return (
    <>
      <PageHeader
        title="어휘 학습"
        description={scope ? `${words.data?.label ?? scopeLabel(scope)} · ${words.data?.items.length ?? 0}개 단어` : undefined}
        actions={
          scope && (
            <>
              <Button variant="outline" onClick={() => navigate(`/tests?${new URLSearchParams(clean(scopeToParams(scope)))}`)} disabled={!items.length}>
                <PencilLine /> 이 범위로 테스트
              </Button>
              <Button onClick={() => complete.mutate()} disabled={!words.data?.items.length || complete.isPending}>
                <CircleCheck /> 학습 완료
              </Button>
            </>
          )
        }
      />

      {/* scope picker */}
      <div className="mb-4 space-y-3 rounded-md border border-border bg-surface p-3">
        <div className="flex flex-wrap items-center gap-3">
          <Segmented<Mode>
            ariaLabel="학습 범위 방식"
            value={mode}
            onChange={(m) => {
              const first = sets.data?.items[0];
              if (m === "set" && first) goScope({ type: "study_set", day: scope?.day ?? first.day, set_index: 1 });
              if (m === "day" && first) goScope({ type: "day", day: scope?.day ?? first.day });
              if (m === "category" && meta.data?.categories[0]) goScope({ type: "category", category: meta.data.categories[0] });
              if (m === "range" && meta.data?.number_min != null)
                goScope({ type: "range", start: meta.data.number_min, end: Math.min(meta.data.number_min + 19, meta.data.number_max ?? 0) });
            }}
            options={[
              { value: "set", label: "DAY 묶음" },
              { value: "day", label: "DAY 전체" },
              { value: "category", label: "주제별" },
              { value: "range", label: "번호 범위" },
            ]}
          />
          {(mode === "set" || mode === "day") && (
            <Select
              aria-label="DAY 선택"
              className="w-32"
              value={scope?.day ?? ""}
              onChange={(e) => goScope(mode === "set" ? { type: "study_set", day: Number(e.target.value), set_index: 1 } : { type: "day", day: Number(e.target.value) })}
            >
              {[...setsByDay.keys()].map((d) => (
                <option key={d} value={d}>
                  DAY {d}
                </option>
              ))}
            </Select>
          )}
          {mode === "set" && scope?.day != null && (
            <div className="flex flex-wrap gap-1">
              {(setsByDay.get(scope.day) ?? []).map((s) => (
                <Button
                  key={s.set_index}
                  size="sm"
                  variant={scope.type === "study_set" && scope.set_index === s.set_index ? "default" : "outline"}
                  onClick={() => goScope({ type: "study_set", day: s.day, set_index: s.set_index })}
                  title={`${s.studied_count}/${s.word_count} 학습`}
                >
                  {s.completed && <Check />}묶음 {s.set_index}
                  <span className="text-xs opacity-70">({s.word_count})</span>
                </Button>
              ))}
            </div>
          )}
          {mode === "category" && (
            <Select aria-label="주제 선택" className="w-56" value={scope?.category ?? ""} onChange={(e) => goScope({ type: "category", category: e.target.value })}>
              {(meta.data?.categories ?? []).map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          )}
          {mode === "range" && (
            <form
              className="flex items-center gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                const s = Number(range.start), en = Number(range.end);
                if (!s || !en || s > en) return toast.error("번호 범위를 올바르게 입력하세요.");
                goScope({ type: "range", start: s, end: en });
              }}
            >
              <Input aria-label="시작 번호" className="w-20" type="number" min={1} value={range.start} onChange={(e) => setRange({ ...range, start: e.target.value })} />
              <span className="text-muted-foreground">~</span>
              <Input aria-label="끝 번호" className="w-20" type="number" min={1} value={range.end} onChange={(e) => setRange({ ...range, end: e.target.value })} />
              <Button size="sm" type="submit" variant="outline">
                적용
              </Button>
              {meta.data?.number_min != null && <span className="text-xs text-muted-foreground">등록 번호 {meta.data.number_min}~{meta.data.number_max}</span>}
            </form>
          )}
          {scope?.type === "ids" && <Badge variant="primary">선택한 어휘 {scope.word_ids?.length}개</Badge>}
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border pt-3">
          <Switch label="영어 숨기기" checked={opts.hideEn} onChange={(v) => setOpt("hideEn", v)} />
          <Switch label="뜻 숨기기" checked={opts.hideKo} onChange={(v) => setOpt("hideKo", v)} />
          <Switch label="발음기호" checked={opts.showPhonetic} onChange={(v) => setOpt("showPhonetic", v)} />
          <Switch label="연어·관련 어휘" checked={opts.showColl} onChange={(v) => setOpt("showColl", v)} />
          <Switch label="무작위 순서" checked={opts.shuffle} onChange={(v) => setOpt("shuffle", v)} />
          {opts.shuffle && (
            <Button size="xs" variant="ghost" onClick={() => updateView({ seed: Math.floor(Math.random() * 100000) })}>
              <Shuffle /> 다시 섞기
            </Button>
          )}
          <Switch label="복습 대상만" checked={opts.reviewOnly} onChange={(v) => setOpt("reviewOnly", v)} />
          {(opts.hideEn || opts.hideKo) && view.revealed.length > 0 && (
            <Button size="xs" variant="ghost" onClick={() => updateView({ revealed: [] })}>
              다시 모두 가리기
            </Button>
          )}
        </div>
      </div>

      {words.isLoading && <Loading />}
      {words.error && <ErrorState error={words.error} onRetry={() => words.refetch()} />}
      {words.data && items.length === 0 && (
        <EmptyState
          title={opts.reviewOnly ? "이 범위에 복습 대상 단어가 없습니다" : "이 범위에 단어가 없습니다"}
          description={opts.reviewOnly ? "'복습 대상만' 표시를 끄면 전체 단어를 볼 수 있습니다." : undefined}
        />
      )}
      {items.length > 0 && (
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-surface text-left text-xs text-muted-foreground">
                <th className="h-9 w-24 border-b border-border px-3 font-medium">번호</th>
                <th className="h-9 border-b border-border px-3 font-medium">단어</th>
                {opts.showPhonetic && <th className="h-9 border-b border-border px-3 font-medium">발음기호</th>}
                <th className="h-9 border-b border-border px-3 font-medium">품사·뜻</th>
                {opts.showColl && <th className="h-9 border-b border-border px-3 font-medium">연어·관련 어휘</th>}
                <th className="h-9 w-28 border-b border-border px-3 font-medium">숙련도</th>
                <th className="h-9 w-32 border-b border-border px-3 font-medium">복습 표시</th>
              </tr>
            </thead>
            <tbody>
              {items.map((w, row) => {
                const enHidden = opts.hideEn && !revealed.has(`en:${w.id}`);
                const koHidden = opts.hideKo && !revealed.has(`ko:${w.id}`);
                const marked = w.status.manual_review;
                const reviewTarget = marked || w.status.review_target;
                return (
                  <tr
                    key={w.id}
                    data-testid="study-row"
                    className={cn("h-11 border-b border-border last:border-0 hover:bg-surface", row === view.row && "bg-primary-soft/40")}
                  >
                    <td className="px-3 tabular text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        {pad3(w.number)}
                        {reviewTarget && (
                          <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-warning" title={marked ? "직접 표시한 복습 단어" : "복습 대상"}>
                            <Repeat className="size-3" />
                            복습
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="px-3">
                      {enHidden ? (
                        <HiddenCell label="단어 보기" onClick={() => reveal(`en:${w.id}`, row)} />
                      ) : (
                        <span className="inline-flex items-center gap-1">
                          <button className="text-[15px] font-semibold hover:text-primary hover:underline" onClick={() => { updateView({ row }); setDetailId(w.id); }}>
                            {w.word}
                          </button>
                          <SpeakButton text={w.word} />
                        </span>
                      )}
                    </td>
                    {opts.showPhonetic && <td className="phonetic px-3 text-[13px] text-muted-foreground">{enHidden ? "" : w.phonetic}</td>}
                    <td className="px-3">
                      {koHidden ? (
                        <HiddenCell label="뜻 보기" onClick={() => reveal(`ko:${w.id}`, row)} />
                      ) : (
                        <div className="space-y-0.5">
                          {w.meanings.map((m, i) => (
                            <div key={i}>
                              <span className="mr-1 text-muted-foreground">{m.pos_ko}.</span>
                              {m.meaning}
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                    {opts.showColl && (
                      <td className="px-3 text-[13px]">
                        {enHidden ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <div className="space-y-0.5">
                            {w.collocations.slice(0, 2).map((c, i) => (
                              <div key={i}>
                                {c.phrase}
                                {!koHidden && c.meaning && <span className="text-muted-foreground"> · {c.meaning}</span>}
                              </div>
                            ))}
                            {w.relations.filter((r) => r.type === "derivative").length > 0 && (
                              <div className="text-xs text-muted-foreground">
                                파생: {w.relations.filter((r) => r.type === "derivative").map((r) => r.word).join(", ")}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                    )}
                    <td className="px-3">
                      <LevelMeter level={w.status.level} />
                    </td>
                    <td className="px-3">
                      <div className="flex items-center gap-1">
                        <Button
                          size="xs"
                          variant={marked ? "secondary" : "ghost"}
                          className={marked ? "text-warning" : "text-muted-foreground"}
                          aria-pressed={marked}
                          onClick={() => {
                            updateView({ row });
                            mark.mutate({ id: w.id, marked: !marked });
                          }}
                        >
                          <Repeat /> {marked ? "표시됨" : "표시"}
                        </Button>
                        <Button size="icon" variant="ghost" className="h-7 w-7 text-muted-foreground" aria-label="상세 보기" onClick={() => { updateView({ row }); setDetailId(w.id); }}>
                          <Info />
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {items.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-[13px] text-muted-foreground">
          <span>
            {allStudied ? "이 범위는 학습 완료 처리되었습니다. " : "목록을 모두 확인했으면 '학습 완료'를 눌러 복습 일정을 시작하세요. "}
            학습 시간은 이 범위를 연 뒤 '학습 완료'까지의 시간으로 기록됩니다.
          </span>
          {nextSet && (
            <Button variant="outline" size="sm" onClick={() => goScope({ type: "study_set", day: nextSet.day, set_index: nextSet.set_index })}>
              다음 묶음: {nextSet.title}
            </Button>
          )}
        </div>
      )}

      <WordDetailDialog wordId={detailId} onClose={() => setDetailId(null)} />
    </>
  );
}

function HiddenCell({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="inline-flex h-7 items-center gap-1 rounded border border-dashed border-input px-2 text-xs text-muted-foreground hover:border-primary hover:text-primary"
    >
      <Eye className="size-3.5" /> {label}
    </button>
  );
}

function clean(p: Record<string, string | number | undefined>): Record<string, string> {
  return Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)]));
}
