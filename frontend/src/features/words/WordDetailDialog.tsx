import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Repeat, Save } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { SpeakButton } from "@/components/SpeakButton";
import { ErrorState, Loading } from "@/components/states";
import { LevelMeter, ReviewBadge, VerdictBadge } from "@/components/status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/input";
import { api, errorMessage } from "@/services/api";
import type { DirectionProgress, WordFull } from "@/types";
import { DIRECTION_LABEL, formatDate, pad3 } from "@/utils";

const REL_LABEL: Record<string, string> = { derivative: "파생어", synonym: "유의어", antonym: "반의어", confusable: "혼동 어휘" };

export function useToggleReviewMark() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, marked }: { id: number; marked: boolean }) => api.put(`/api/words/${id}/review-mark`, { marked }),
    onSuccess: (_, v) => {
      qc.invalidateQueries({ queryKey: ["study-words"] });
      qc.invalidateQueries({ queryKey: ["word", v.id] });
      qc.invalidateQueries({ queryKey: ["words"] });
      qc.invalidateQueries({ queryKey: ["reviews"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success(v.marked ? "복습 대상으로 표시했습니다." : "복습 표시를 해제했습니다.");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-border py-3 first:border-t-0 first:pt-0">
      <h4 className="mb-2 text-xs font-semibold text-muted-foreground">{title}</h4>
      {children}
    </section>
  );
}

function DirRow({ label, p }: { label: string; p: DirectionProgress | null }) {
  return (
    <tr className="border-b border-border last:border-0">
      <td className="py-1.5 pr-3 text-muted-foreground">{label}</td>
      <td className="py-1.5 pr-3">
        <LevelMeter level={p?.level ?? 0} />
      </td>
      <td className="py-1.5 pr-3 tabular">{p ? `${p.correct_count}/${p.total_tests}` : "0/0"}</td>
      <td className="py-1.5 pr-3 tabular">{p ? p.wrong_count + p.dont_know_count : 0}</td>
      <td className="py-1.5 pr-3 tabular">{p?.streak ?? 0}</td>
      <td className="py-1.5 tabular">{formatDate(p?.next_review_date)}</td>
    </tr>
  );
}

export function WordDetailDialog({ wordId, onClose, onEdit }: { wordId: number | null; onClose: () => void; onEdit?: (w: WordFull) => void }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["word", wordId],
    queryFn: () => api.get<WordFull>(`/api/words/${wordId}`),
    enabled: wordId != null,
  });
  const [memo, setMemo] = useState("");
  useEffect(() => setMemo(q.data?.memo ?? ""), [q.data?.memo, q.data?.id]);
  const saveMemo = useMutation({
    mutationFn: () => api.patch(`/api/words/${wordId}`, { memo: memo.trim() || null }),
    onSuccess: () => {
      toast.success("메모를 저장했습니다.");
      qc.invalidateQueries({ queryKey: ["word", wordId] });
      qc.invalidateQueries({ queryKey: ["words"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const mark = useToggleReviewMark();
  const w = q.data;

  return (
    <Dialog open={wordId != null} onOpenChange={(o) => !o && onClose()}>
      {wordId != null && (
        <DialogContent wide title={w ? <span className="flex items-center gap-2">{w.word}<SpeakButton text={w.word} /></span> : "단어 상세"} description={w ? `${pad3(w.number)} · DAY ${w.day ?? "—"} · ${w.category ?? "미분류"}` : undefined}>
          {q.isLoading && <Loading />}
          {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
          {w && (
            <div className="text-sm">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                {w.phonetic && <span className="phonetic text-muted-foreground">{w.phonetic}</span>}
                <LevelMeter level={w.status.level} />
                {w.status.manual_review && <ReviewBadge label="직접 표시" />}
                {w.status.review_target && !w.status.manual_review && <ReviewBadge label="복습 대상" />}
                {w.is_sample && <Badge variant="outline">예시 데이터</Badge>}
                {w.archived && <Badge variant="outline">보관됨</Badge>}
                <div className="ml-auto flex gap-1.5">
                  <Button size="sm" variant={w.status.manual_review ? "secondary" : "outline"} onClick={() => mark.mutate({ id: w.id, marked: !w.status.manual_review })}>
                    <Repeat /> {w.status.manual_review ? "복습 표시 해제" : "복습 표시"}
                  </Button>
                  {onEdit && (
                    <Button size="sm" variant="outline" onClick={() => onEdit(w)}>
                      <Pencil /> 수정
                    </Button>
                  )}
                </div>
              </div>

              <Section title="품사 · 뜻">
                <ul className="space-y-1">
                  {w.meanings.map((m, i) => (
                    <li key={i}>
                      <span className="mr-1.5 text-muted-foreground">{m.pos_ko}.</span>
                      <span className={i === 0 ? "font-medium" : ""}>{m.meaning}</span>
                      {i === 0 && w.meanings.length > 1 && <span className="ml-2 text-xs text-muted-foreground">핵심 뜻</span>}
                      {i > 0 && <span className="ml-2 text-xs text-muted-foreground">추가 뜻</span>}
                      {m.answers.length > 0 && <span className="ml-2 text-xs text-muted-foreground">허용 답안: {m.answers.join(", ")}</span>}
                    </li>
                  ))}
                </ul>
                {w.spellings.length > 0 && (
                  <p className="mt-1.5 text-xs text-muted-foreground">허용 철자: {w.spellings.map((s) => s.spelling).join(", ")}</p>
                )}
              </Section>

              {w.collocations.length > 0 && (
                <Section title="연어">
                  <ul className="space-y-0.5">
                    {w.collocations.map((c, i) => (
                      <li key={i}>
                        {c.phrase} {c.meaning && <span className="text-muted-foreground">— {c.meaning}</span>}
                      </li>
                    ))}
                  </ul>
                </Section>
              )}

              {w.relations.length > 0 && (
                <Section title="파생어 · 유의어 · 혼동 어휘">
                  <div className="flex flex-wrap gap-x-5 gap-y-1">
                    {Object.entries(REL_LABEL).map(([type, label]) => {
                      const xs = w.relations.filter((r) => r.type === type);
                      return xs.length ? (
                        <span key={type}>
                          <span className="text-muted-foreground">{label}: </span>
                          {xs.map((r) => r.word).join(", ")}
                        </span>
                      ) : null;
                    })}
                  </div>
                </Section>
              )}

              {w.examples.length > 0 && (
                <Section title="예문">
                  {w.examples.map((e, i) => (
                    <div key={i} className="mb-1.5">
                      <p>{e.sentence}</p>
                      {e.translation && <p className="text-muted-foreground">{e.translation}</p>}
                    </div>
                  ))}
                </Section>
              )}

              <Section title="학습 상태 · 복습 일정">
                <table className="w-full text-[13px]">
                  <thead>
                    <tr className="text-left text-xs text-muted-foreground">
                      <th className="pb-1 font-normal">방향</th>
                      <th className="pb-1 font-normal">숙련도</th>
                      <th className="pb-1 font-normal">정답/시도</th>
                      <th className="pb-1 font-normal">오답</th>
                      <th className="pb-1 font-normal">연속 정답</th>
                      <th className="pb-1 font-normal">다음 복습</th>
                    </tr>
                  </thead>
                  <tbody>
                    <DirRow label={DIRECTION_LABEL.en_ko} p={w.status.en_ko} />
                    <DirRow label={DIRECTION_LABEL.ko_en} p={w.status.ko_en} />
                  </tbody>
                </table>
                <p className="mt-1.5 text-xs text-muted-foreground">
                  최초 학습일 {formatDate(w.status.first_studied_date)} · 마지막 학습 {formatDate(w.status.last_studied_at)}
                </p>
              </Section>

              <Section title={`테스트 이력 (${w.history.length})`}>
                {w.history.length === 0 ? (
                  <p className="text-muted-foreground">아직 테스트 기록이 없습니다.</p>
                ) : (
                  <div className="max-h-48 overflow-y-auto">
                    <table className="w-full text-[13px]">
                      <tbody>
                        {w.history.map((h, i) => (
                          <tr key={i} className="border-b border-border last:border-0">
                            <td className="py-1 pr-2 tabular text-muted-foreground">{formatDate(h.date)}</td>
                            <td className="py-1 pr-2 text-muted-foreground">{DIRECTION_LABEL[h.direction]}</td>
                            <td className="py-1 pr-2">{h.user_answer || <span className="text-muted-foreground">(미입력)</span>}</td>
                            <td className="py-1 pr-2">
                              <VerdictBadge verdict={h.verdict} />
                            </td>
                            <td className="py-1 text-xs text-muted-foreground">{h.verdict_source === "manual" ? "수동" : ""}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Section>

              <Section title="메모">
                <Textarea value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="헷갈리는 점, 암기 팁 등" rows={2} />
                <div className="mt-2 flex justify-end">
                  <Button size="sm" variant="outline" disabled={saveMemo.isPending || memo === (w.memo ?? "")} onClick={() => saveMemo.mutate()}>
                    <Save /> 메모 저장
                  </Button>
                </div>
              </Section>
            </div>
          )}
        </DialogContent>
      )}
    </Dialog>
  );
}
