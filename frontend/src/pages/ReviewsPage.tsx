import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, CircleCheck, PencilLine, Repeat } from "lucide-react";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import { SpeakButton } from "@/components/SpeakButton";
import { EmptyState, ErrorState, Loading, PageHeader } from "@/components/states";
import { LevelMeter, ReviewBadge, VerdictBadge } from "@/components/status";
import { Button } from "@/components/ui/button";
import { useToggleReviewMark, WordDetailDialog } from "@/features/words/WordDetailDialog";
import { useSettings } from "@/hooks/useSettings";
import { api, errorMessage } from "@/services/api";
import type { DirectionProgress, ReviewList, TestSession } from "@/types";
import { cn, DIRECTION_LABEL, formatDate, pad3, shortDate } from "@/utils";

const ORDER = ["due", "overdue", "recent_wrong", "repeated_wrong", "manual", "weak_en_ko", "weak_ko_en", "long_term"];

export function ReviewsPage() {
  const [params, setParams] = useSearchParams();
  const cat = params.get("category") ?? "due";
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { settings } = useSettings();
  const q = useQuery({ queryKey: ["reviews", cat], queryFn: () => api.get<ReviewList>("/api/reviews", { category: cat }) });
  const [detail, setDetail] = useState<number | null>(null);
  const mark = useToggleReviewMark();

  const startTest = useMutation({
    mutationFn: (ids: number[]) =>
      api.post<TestSession>("/api/tests", {
        config: {
          scope: { type: "ids", word_ids: ids },
          count: Math.min(ids.length, 50),
          direction: cat === "weak_en_ko" ? "en_ko" : cat === "weak_ko_en" ? "ko_en" : "mixed",
          en_ko_ratio: settings.en_ko_ratio,
          prioritize_weak: true,
          prioritize_recent_wrong: false,
          exclude_mastered: false,
          shuffle: true,
          time_limit_minutes: null,
          first_letter_hint: false,
          require_all_meanings: false,
          mode: "batch",
        },
      }),
    onSuccess: (t) => {
      qc.invalidateQueries({ queryKey: ["tests"] });
      navigate(`/tests/${t.id}`);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const items = q.data?.items ?? [];
  const ids = items.map((i) => i.id);

  return (
    <>
      <PageHeader
        title="복습 센터"
        description="간격 반복 일정(최초 학습일 기준 D+1·3·7·14·30)과 오답 기록을 바탕으로 복습할 어휘를 모았습니다. 직접 표시한 복습은 알고리즘 일정과 별도로 관리됩니다."
        actions={
          <>
            <Button variant="outline" disabled={!ids.length} onClick={() => navigate(`/study?type=ids&ids=${ids.join(",")}`)}>
              <BookOpen /> 목록으로 학습
            </Button>
            <Button disabled={!ids.length || startTest.isPending} onClick={() => startTest.mutate(ids)}>
              <PencilLine /> 이 목록으로 테스트
            </Button>
          </>
        }
      />
      <div className="mb-4 flex flex-wrap gap-1.5" role="tablist" aria-label="복습 분류">
        {ORDER.map((k) => (
          <button
            key={k}
            role="tab"
            aria-selected={cat === k}
            onClick={() => setParams({ category: k })}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-[13px]",
              cat === k ? "border-primary bg-primary-soft font-medium text-primary" : "border-border text-muted-foreground hover:bg-muted",
            )}
          >
            {q.data?.labels[k] ?? k}
            <span className="tabular text-xs">{q.data?.counts[k] ?? "·"}</span>
          </button>
        ))}
      </div>

      {q.isLoading && <Loading />}
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.data && items.length === 0 && (
        <EmptyState
          icon={<CircleCheck />}
          title={`'${q.data.labels[cat]}'에 해당하는 어휘가 없습니다`}
          description={cat === "due" ? "오늘 복습할 어휘를 모두 처리했거나 아직 학습 기록이 없습니다." : undefined}
        />
      )}
      {items.length > 0 && (
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-surface text-left text-xs text-muted-foreground">
                <th className="h-9 whitespace-nowrap border-b border-border px-3 font-medium">번호</th>
                <th className="h-9 whitespace-nowrap border-b border-border px-3 font-medium">단어 · 뜻</th>
                <th className="h-9 whitespace-nowrap border-b border-border px-3 font-medium">숙련도 (영한 / 한영)</th>
                <th className="h-9 whitespace-nowrap border-b border-border px-3 font-medium">시험 · 정답 · 오답</th>
                <th className="h-9 whitespace-nowrap border-b border-border px-3 font-medium">연속 정답</th>
                <th className="h-9 whitespace-nowrap border-b border-border px-3 font-medium">마지막 결과</th>
                <th className="h-9 whitespace-nowrap border-b border-border px-3 font-medium">마지막 학습</th>
                <th className="h-9 whitespace-nowrap border-b border-border px-3 font-medium">다음 복습</th>
                <th className="h-9 whitespace-nowrap border-b border-border px-3 font-medium">오답 이력</th>
                <th className="h-9 whitespace-nowrap border-b border-border px-3 font-medium">수동 표시</th>
              </tr>
            </thead>
            <tbody>
              {items.map((w) => {
                const s = w.status;
                const overdue = s.categories.includes("overdue");
                return (
                  <tr key={w.id} className="border-b border-border align-top last:border-0 hover:bg-surface">
                    <td className="px-3 py-2 tabular text-muted-foreground">{pad3(w.number)}</td>
                    <td className="px-3 py-2">
                      <span className="inline-flex items-center gap-1">
                        <button className="font-semibold hover:text-primary hover:underline" onClick={() => setDetail(w.id)}>
                          {w.word}
                        </button>
                        <SpeakButton text={w.word} />
                      </span>
                      <div className="text-[13px] text-muted-foreground">{w.meanings.map((m) => `${m.pos_ko}. ${m.meaning}`).join(" / ")}</div>
                    </td>
                    <td className="px-3 py-2">
                      <div className="space-y-1">
                        <DirLevel label="영한" p={s.en_ko} />
                        <DirLevel label="한영" p={s.ko_en} />
                      </div>
                    </td>
                    <td className="px-3 py-2 tabular">
                      {s.total_tests} · <span className="text-success">{s.correct_count}</span> · <span className="text-danger">{s.wrong_count}</span>
                    </td>
                    <td className="px-3 py-2 tabular">{s.streak}</td>
                    <td className="px-3 py-2">
                      <VerdictBadge verdict={s.last_result} />
                    </td>
                    <td className="px-3 py-2 tabular text-[13px]">{formatDate(s.last_tested_date ?? s.first_studied_date)}</td>
                    <td className={cn("px-3 py-2 tabular text-[13px]", overdue && "text-danger")}>
                      {formatDate(s.next_review_date)}
                      {overdue && <div className="text-xs">기한 초과</div>}
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {w.wrong_history.length === 0 ? (
                        <span className="text-muted-foreground">—</span>
                      ) : (
                        <ul className="space-y-0.5">
                          {w.wrong_history.slice(0, 3).map((h, i) => (
                            <li key={i} className="whitespace-nowrap">
                              <span className="text-muted-foreground">{shortDate(h.date)} {DIRECTION_LABEL[h.direction]}</span> {h.user_answer?.trim() || "(미입력)"}
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {s.manual_review ? (
                        <Button size="xs" variant="ghost" onClick={() => mark.mutate({ id: w.id, marked: false })} title="직접 표시만 해제합니다. 알고리즘 복습 일정은 유지됩니다.">
                          <ReviewBadge label="표시됨" /> 해제
                        </Button>
                      ) : (
                        <Button size="xs" variant="ghost" className="text-muted-foreground" onClick={() => mark.mutate({ id: w.id, marked: true })}>
                          <Repeat /> 표시
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <WordDetailDialog wordId={detail} onClose={() => setDetail(null)} />
    </>
  );
}

function DirLevel({ label, p }: { label: string; p: DirectionProgress | null }) {
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="w-7 text-muted-foreground">{label}</span>
      <LevelMeter level={p?.level ?? 0} />
    </div>
  );
}
