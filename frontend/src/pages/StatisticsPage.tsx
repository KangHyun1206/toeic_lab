import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, LabelList, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { EmptyState, ErrorState, Loading, PageHeader } from "@/components/states";
import { LEVEL_LABELS, Stat } from "@/components/status";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Segmented } from "@/components/ui/segmented";
import { WordDetailDialog } from "@/features/words/WordDetailDialog";
import { api } from "@/services/api";
import type { WordBrief } from "@/types";
import { cn, formatDate, pad3, pct, shortDate } from "@/utils";

interface Stats {
  range: { days: number; start: string | null; end: string };
  totals: {
    registered: number;
    studied: number;
    mastered: number;
    weak: number;
    tests: number;
    answers: number;
    study_minutes_period: number;
    study_minutes_total: number;
    streak: number;
    longest_streak: number;
    avg_score: number | null;
  };
  daily: { date: string; new_words: number; studied_words: number; tests: number; avg_score: number | null; minutes: number }[];
  by_direction: Record<"en_ko" | "ko_en", { total: number; rate: number | null }>;
  by_category: { category: string; total: number; rate: number | null }[];
  level_distribution: { level: number; count: number }[];
  top_wrong: WordBrief[];
  calendar: { date: string; words: number; minutes: number; tests: number }[];
}

const AXIS = { fontSize: 11, fill: "var(--muted-foreground)" };
const tooltipStyle = {
  contentStyle: { background: "var(--background)", border: "1px solid var(--border)", borderRadius: 6, fontSize: 12, color: "var(--foreground)" },
  labelStyle: { color: "var(--muted-foreground)" },
  cursor: { fill: "var(--muted)" },
};

export function StatisticsPage() {
  const [days, setDays] = useState("30");
  const [detail, setDetail] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);
  const q = useQuery({ queryKey: ["statistics", days], queryFn: () => api.get<Stats>("/api/statistics", { days }) });

  const header = (
    <PageHeader
      title="학습 통계"
      description="모든 수치는 실제 학습·테스트 기록에서 계산됩니다. 어휘 테스트 점수는 토익 예상 점수가 아닙니다."
      actions={
        <Segmented
          ariaLabel="기간"
          value={days}
          onChange={setDays}
          options={[
            { value: "7", label: "7일" },
            { value: "30", label: "30일" },
            { value: "90", label: "90일" },
            { value: "0", label: "전체" },
          ]}
        />
      }
    />
  );
  if (q.isLoading) return (<>{header}<Loading /></>);
  if (q.error) return (<>{header}<ErrorState error={q.error} onRetry={() => q.refetch()} /></>);
  const s = q.data!;
  const t = s.totals;
  const hasActivity = s.daily.some((d) => d.studied_words || d.tests || d.minutes);
  const daily = s.daily.map((d) => ({ ...d, label: shortDate(d.date) }));
  const scored = daily.filter((d) => d.avg_score != null);

  return (
    <>
      {header}
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        <Stat label="등록 어휘" value={t.registered.toLocaleString()} />
        <Stat label="누적 학습 어휘" value={t.studied.toLocaleString()} />
        <Stat label="숙달 어휘 (L4)" value={t.mastered} tone="success" />
        <Stat label="취약 어휘 (L1)" value={t.weak} tone={t.weak ? "danger" : undefined} />
        <Stat label="기간 내 테스트" value={t.tests} sub={t.avg_score != null ? `평균 ${t.avg_score}점` : undefined} />
        <Stat label="기간 학습 시간" value={`${Math.round(t.study_minutes_period)}분`} />
        <Stat label="누적 학습 시간" value={`${Math.round(t.study_minutes_total)}분`} />
        <Stat label="연속 학습일" value={`${t.streak}일`} sub={`최장 ${t.longest_streak}일`} />
      </div>

      {!hasActivity && t.studied === 0 ? (
        <EmptyState title="아직 학습 기록이 없습니다" description="어휘 학습에서 '학습 완료'를 누르거나 테스트를 제출하면 통계가 쌓입니다." />
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          <ChartCard title="일별 신규 학습 어휘" description="'학습 완료'로 처음 학습한 단어 수">
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={daily} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
                <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} minTickGap={16} />
                <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} />
                <Tooltip {...tooltipStyle} formatter={(v) => [`${v}개`, "신규 학습"]} />
                <Bar isAnimationActive={false} dataKey="new_words" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>

          <ChartCard title="일별 테스트 점수" description="해당 날짜에 제출한 테스트의 평균 (100점 만점)">
            {scored.length === 0 ? (
              <p className="py-16 text-center text-[13px] text-muted-foreground">기간 내 테스트 기록이 없습니다.</p>
            ) : (
              <ResponsiveContainer width="100%" height={220}>
                <LineChart data={scored} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
                  <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} minTickGap={16} />
                  <YAxis domain={[0, 100]} tick={AXIS} tickLine={false} axisLine={false} />
                  <Tooltip {...tooltipStyle} cursor={{ stroke: "var(--border)" }} formatter={(v) => [`${v}점`, "평균 점수"]} />
                  <Line isAnimationActive={false} type="monotone" dataKey="avg_score" stroke="var(--chart-1)" strokeWidth={2} dot={{ r: 4, fill: "var(--chart-1)", stroke: "var(--background)", strokeWidth: 2 }} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </ChartCard>

          <ChartCard title="영한 · 한영 정답률 비교" description="기간 내 문항 기준 (부분 정답 0.5점)">
            <div className="grid grid-cols-2 gap-3 py-2">
              {(["en_ko", "ko_en"] as const).map((d) => {
                const x = s.by_direction[d];
                return (
                  <div key={d} className="rounded border border-border px-4 py-3">
                    <div className="text-xs text-muted-foreground">{d === "en_ko" ? "영어 → 한국어" : "한국어 → 영어"}</div>
                    <div className="mt-1 text-2xl font-semibold tabular">{pct(x.rate)}</div>
                    <div className="mt-2 h-1.5 rounded-full bg-muted">
                      <div className="h-full rounded-full bg-[var(--chart-1)]" style={{ width: `${x.rate ?? 0}%` }} />
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">{x.total}문항</div>
                  </div>
                );
              })}
            </div>
            {s.by_direction.en_ko.rate != null && s.by_direction.ko_en.rate != null && (
              <p className="text-[13px] text-muted-foreground">
                {Math.abs(s.by_direction.en_ko.rate - s.by_direction.ko_en.rate) < 5
                  ? "두 방향의 정답률이 비슷합니다."
                  : `${s.by_direction.en_ko.rate < s.by_direction.ko_en.rate ? "영한" : "한영"} 방향이 더 약합니다. 해당 방향 위주로 테스트해 보세요.`}
              </p>
            )}
          </ChartCard>

          <ChartCard title="숙련도 분포" description="현재 등록된 어휘 기준">
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={s.level_distribution.map((l) => ({ ...l, label: `L${l.level} ${LEVEL_LABELS[l.level]}` }))} margin={{ top: 18, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
                <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} />
                <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} />
                <Tooltip {...tooltipStyle} formatter={(v) => [`${v}개`, "어휘 수"]} />
                <Bar isAnimationActive={false} dataKey="count" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={48}>
                  <LabelList dataKey="count" position="top" style={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>

          <ChartCard title="주제별 정답률" description="낮은 순 — 약한 주제부터 표시">
            {s.by_category.length === 0 ? (
              <p className="py-16 text-center text-[13px] text-muted-foreground">기간 내 테스트 기록이 없습니다.</p>
            ) : (
              <ResponsiveContainer width="100%" height={Math.max(120, s.by_category.length * 34 + 20)}>
                <BarChart layout="vertical" data={s.by_category} margin={{ top: 0, right: 40, left: 8, bottom: 0 }}>
                  <XAxis type="number" domain={[0, 100]} hide />
                  <YAxis type="category" dataKey="category" tick={AXIS} tickLine={false} axisLine={false} width={110} />
                  <Tooltip {...tooltipStyle} formatter={(v, _n, p) => [`${v}% (${(p.payload as { total: number }).total}문항)`, "정답률"]} />
                  <Bar isAnimationActive={false} dataKey="rate" fill="var(--chart-1)" radius={[0, 4, 4, 0]} maxBarSize={18}>
                    <LabelList dataKey="rate" position="right" formatter={(v: unknown) => `${v}%`} style={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </ChartCard>

          <ChartCard title="학습 달력" description="최근 1년, 하루 학습 단어 수 + 테스트 횟수 (진할수록 많음)">
            <Calendar data={s.calendar} end={s.range.end} />
          </ChartCard>

          <Card className="lg:col-span-2">
            <CardHeader title="반복 오답 어휘 TOP 20" description="누적 오답+모름 횟수 기준" />
            <CardContent>
              {s.top_wrong.length === 0 ? (
                <p className="text-[13px] text-muted-foreground">틀린 어휘가 없습니다.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-muted-foreground">
                      <th className="pb-1.5 font-medium">#</th>
                      <th className="pb-1.5 font-medium">번호</th>
                      <th className="pb-1.5 font-medium">단어</th>
                      <th className="pb-1.5 font-medium">뜻</th>
                      <th className="pb-1.5 text-right font-medium">오답</th>
                      <th className="pb-1.5 text-right font-medium">정답</th>
                      <th className="pb-1.5 text-right font-medium">다음 복습</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.top_wrong.map((w, i) => (
                      <tr key={w.id} className="border-t border-border">
                        <td className="py-1.5 tabular text-muted-foreground">{i + 1}</td>
                        <td className="py-1.5 tabular text-muted-foreground">{pad3(w.number)}</td>
                        <td className="py-1.5">
                          <button className="font-semibold hover:text-primary hover:underline" onClick={() => setDetail(w.id)}>
                            {w.word}
                          </button>
                        </td>
                        <td className="py-1.5 text-[13px] text-muted-foreground">{w.meanings.map((m) => m.meaning).join(" / ")}</td>
                        <td className="py-1.5 text-right tabular text-danger">{w.status.wrong_count}</td>
                        <td className="py-1.5 text-right tabular">{w.status.correct_count}</td>
                        <td className="py-1.5 text-right tabular text-[13px]">{formatDate(w.status.next_review_date)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>

          <Card className="lg:col-span-2">
            <CardHeader
              title="일별 기록 표"
              action={
                <button className="text-[13px] text-primary hover:underline" onClick={() => setShowTable((v) => !v)}>
                  {showTable ? "접기" : "표로 보기"}
                </button>
              }
            />
            {showTable && (
              <CardContent>
                <div className="max-h-80 overflow-y-auto">
                  <table className="w-full text-[13px]">
                    <thead className="sticky top-0 bg-background text-left text-xs text-muted-foreground">
                      <tr>
                        <th className="py-1 font-medium">날짜</th>
                        <th className="py-1 text-right font-medium">신규 학습</th>
                        <th className="py-1 text-right font-medium">학습 단어</th>
                        <th className="py-1 text-right font-medium">테스트</th>
                        <th className="py-1 text-right font-medium">평균 점수</th>
                        <th className="py-1 text-right font-medium">학습 시간(분)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...s.daily].reverse().map((d) => (
                        <tr key={d.date} className="border-t border-border tabular">
                          <td className="py-1">{formatDate(d.date)}</td>
                          <td className="py-1 text-right">{d.new_words}</td>
                          <td className="py-1 text-right">{d.studied_words}</td>
                          <td className="py-1 text-right">{d.tests}</td>
                          <td className="py-1 text-right">{d.avg_score ?? "—"}</td>
                          <td className="py-1 text-right">{d.minutes}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            )}
          </Card>
        </div>
      )}
      <WordDetailDialog wordId={detail} onClose={() => setDetail(null)} />
    </>
  );
}

function ChartCard({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader title={title} description={description} />
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function Calendar({ data, end }: { data: Stats["calendar"]; end: string }) {
  const map = new Map(data.map((d) => [d.date, d]));
  const endD = new Date(end + "T00:00:00");
  const start = new Date(endD);
  start.setDate(start.getDate() - 7 * 26 + 1 - start.getDay()); // ~26 weeks, aligned to Sunday
  const cells: { date: string; v: number; tip: string }[] = [];
  for (let d = new Date(start); d <= endD; d.setDate(d.getDate() + 1)) {
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const x = map.get(key);
    const v = x ? x.words + x.tests * 10 : 0;
    cells.push({ date: key, v, tip: x ? `${formatDate(key)} · 학습 ${x.words}개 · 테스트 ${x.tests}회 · ${x.minutes}분` : `${formatDate(key)} · 기록 없음` });
  }
  const max = Math.max(1, ...cells.map((c) => c.v));
  const level = (v: number) => (v === 0 ? 0 : Math.min(4, Math.ceil((v / max) * 4)));
  const weeks: (typeof cells)[] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  const opacity = ["", "opacity-30", "opacity-55", "opacity-80", "opacity-100"];
  return (
    <div>
      <div className="flex gap-[3px] overflow-x-auto pb-1" role="img" aria-label="학습 달력">
        {weeks.map((w, i) => (
          <div key={i} className="flex flex-col gap-[3px]">
            {w.map((c) => (
              <div key={c.date} title={c.tip} className={cn("size-3 rounded-[2px]", c.v === 0 ? "bg-muted" : cn("bg-[var(--chart-1)]", opacity[level(c.v)]))} />
            ))}
          </div>
        ))}
      </div>
      <div className="mt-2 flex items-center gap-1.5 text-[11px] text-muted-foreground">
        적음
        {[0, 1, 2, 3, 4].map((l) => (
          <span key={l} className={cn("size-3 rounded-[2px]", l === 0 ? "bg-muted" : cn("bg-[var(--chart-1)]", opacity[l]))} />
        ))}
        많음 · 최근 26주 (마우스를 올리면 상세)
      </div>
    </div>
  );
}
