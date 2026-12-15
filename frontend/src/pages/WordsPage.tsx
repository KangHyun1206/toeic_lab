import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, Info, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";
import { useConfirm } from "@/components/ConfirmDialog";
import { SpeakButton } from "@/components/SpeakButton";
import { EmptyState, ErrorState, Loading, PageHeader } from "@/components/states";
import { LEVEL_LABELS, LevelMeter, ReviewBadge } from "@/components/status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { ImportPanel } from "@/features/words/ImportPanel";
import { WordDetailDialog } from "@/features/words/WordDetailDialog";
import { WordForm } from "@/features/words/WordForm";
import { api, errorMessage } from "@/services/api";
import type { WordBrief, WordFull, WordsMeta } from "@/types";
import { cn, pad3 } from "@/utils";

type Tab = "list" | "import" | "duplicates";
const POS_LABEL: Record<string, string> = { noun: "명사", verb: "동사", adjective: "형용사", adverb: "부사", preposition: "전치사", conjunction: "접속사", pronoun: "대명사", phrase: "구", other: "기타" };

export function WordsPage() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") as Tab) ?? "list";
  return (
    <>
      <PageHeader
        title="전체 단어장"
        description="등록된 모든 어휘를 검색·관리합니다. 수정하거나 다시 가져와도 학습 이력은 유지되며, 시험에 사용된 단어는 삭제 대신 보관됩니다."
        actions={
          <Segmented<Tab>
            ariaLabel="단어장 탭"
            value={tab}
            onChange={(t) => setParams(t === "list" ? {} : { tab: t })}
            options={[
              { value: "list", label: "어휘 목록" },
              { value: "import", label: "가져오기" },
              { value: "duplicates", label: "중복 검사" },
            ]}
          />
        }
      />
      {tab === "list" && <WordList />}
      {tab === "import" && <ImportPanel />}
      {tab === "duplicates" && <Duplicates />}
    </>
  );
}

function WordList() {
  const qc = useQueryClient();
  const { confirm, dialog } = useConfirm();
  const [qInput, setQInput] = useState("");
  const [f, setF] = useState({ q: "", field: "all", pos: "", day: "", category: "", level: "", archived: "active", sort: "number", page: 1 });
  useEffect(() => {
    const t = setTimeout(() => setF((x) => ({ ...x, q: qInput, page: 1 })), 250);
    return () => clearTimeout(t);
  }, [qInput]);
  const upd = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch, page: patch.page ?? 1 }));

  const meta = useQuery({ queryKey: ["words-meta"], queryFn: () => api.get<WordsMeta>("/api/words/meta") });
  const q = useQuery({
    queryKey: ["words", f],
    queryFn: () => api.get<{ items: WordBrief[]; total: number; page: number; page_size: number }>("/api/words", { ...f, page_size: 100 }),
    placeholderData: keepPreviousData,
  });
  const [detail, setDetail] = useState<number | null>(null);
  const [editing, setEditing] = useState<WordFull | null | "new">(null);

  const invalidate = () => ["words", "word", "words-meta", "study-sets", "study-words", "dashboard", "reviews"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  const act = useMutation({
    mutationFn: ({ id, action }: { id: number; action: "archive" | "restore" | "delete" }) =>
      action === "archive" ? api.del(`/api/words/${id}`) : action === "restore" ? api.post(`/api/words/${id}/restore`) : api.del(`/api/words/${id}?permanent=true`),
    onSuccess: (_, v) => {
      toast.success(v.action === "archive" ? "보관했습니다. 학습 목록과 출제에서 제외됩니다." : v.action === "restore" ? "보관을 해제했습니다." : "영구 삭제했습니다.");
      invalidate();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const total = q.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / 100));

  return (
    <>
      {dialog}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input aria-label="검색어" className="w-64 pl-8" placeholder="영어 단어, 한국어 뜻, 연어 검색" value={qInput} onChange={(e) => setQInput(e.target.value)} />
        </div>
        <Select aria-label="검색 대상" className="w-32" value={f.field} onChange={(e) => upd({ field: e.target.value })}>
          <option value="all">전체</option>
          <option value="word">영어 단어</option>
          <option value="meaning">한국어 뜻</option>
          <option value="collocation">연어</option>
        </Select>
        <Select aria-label="품사" className="w-32" value={f.pos} onChange={(e) => upd({ pos: e.target.value })}>
          <option value="">품사 전체</option>
          {(meta.data?.parts_of_speech ?? []).map((p) => (
            <option key={p} value={p}>
              {POS_LABEL[p] ?? p}
            </option>
          ))}
        </Select>
        <Select aria-label="DAY" className="w-32" value={f.day} onChange={(e) => upd({ day: e.target.value })}>
          <option value="">DAY 전체</option>
          {(meta.data?.days ?? []).map((d) => (
            <option key={d} value={d}>
              DAY {d}
            </option>
          ))}
        </Select>
        <Select aria-label="주제" className="w-40" value={f.category} onChange={(e) => upd({ category: e.target.value })}>
          <option value="">주제 전체</option>
          {(meta.data?.categories ?? []).map((c) => (
            <option key={c}>{c}</option>
          ))}
        </Select>
        <Select aria-label="숙련도" className="w-36" value={f.level} onChange={(e) => upd({ level: e.target.value })}>
          <option value="">숙련도 전체</option>
          {LEVEL_LABELS.map((l, i) => (
            <option key={i} value={i}>
              L{i} {l}
            </option>
          ))}
        </Select>
        <Select aria-label="정렬" className="w-36" value={f.sort} onChange={(e) => upd({ sort: e.target.value })}>
          <option value="number">학습 번호순</option>
          <option value="alpha">알파벳순</option>
          <option value="wrong">오답 횟수순</option>
          <option value="recent">최근 등록순</option>
        </Select>
        <Select aria-label="보관 상태" className="w-32" value={f.archived} onChange={(e) => upd({ archived: e.target.value })}>
          <option value="active">사용 중</option>
          <option value="archived">보관됨</option>
          <option value="all">모두</option>
        </Select>
        <Button className="ml-auto" onClick={() => setEditing("new")}>
          <Plus /> 어휘 추가
        </Button>
      </div>

      {q.isLoading && <Loading />}
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.data && q.data.items.length === 0 && <EmptyState title="조건에 맞는 어휘가 없습니다" description={f.q || f.pos || f.day || f.category || f.level ? "검색어나 필터를 바꿔 보세요." : "가져오기 탭에서 어휘를 등록하세요."} />}
      {q.data && q.data.items.length > 0 && (
        <>
          <p className="mb-2 text-xs text-muted-foreground">
            {total.toLocaleString()}개 {q.isFetching && "· 갱신 중…"}
          </p>
          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="bg-surface text-left text-xs text-muted-foreground">
                  <th className="h-9 border-b border-border px-3 font-medium">번호</th>
                  <th className="h-9 border-b border-border px-3 font-medium">단어</th>
                  <th className="h-9 border-b border-border px-3 font-medium">품사·뜻</th>
                  <th className="h-9 border-b border-border px-3 font-medium">DAY</th>
                  <th className="h-9 border-b border-border px-3 font-medium">주제</th>
                  <th className="h-9 border-b border-border px-3 font-medium">숙련도</th>
                  <th className="h-9 border-b border-border px-3 font-medium">오답</th>
                  <th className="h-9 border-b border-border px-3 font-medium">메모</th>
                  <th className="h-9 w-40 border-b border-border px-3 font-medium" />
                </tr>
              </thead>
              <tbody>
                {q.data.items.map((w) => (
                  <tr key={w.id} className={cn("h-11 border-b border-border last:border-0 hover:bg-surface", w.archived && "text-muted-foreground")} data-testid="word-row">
                    <td className="px-3 tabular text-muted-foreground">{pad3(w.number)}</td>
                    <td className="px-3">
                      <span className="inline-flex items-center gap-1">
                        <button className="font-semibold hover:text-primary hover:underline" onClick={() => setDetail(w.id)}>
                          {w.word}
                        </button>
                        <SpeakButton text={w.word} />
                        {w.status.manual_review && <ReviewBadge />}
                        {w.is_sample && <Badge variant="outline">예시</Badge>}
                        {w.archived && <Badge variant="outline">보관됨</Badge>}
                      </span>
                    </td>
                    <td className="max-w-md px-3 text-[13px]">{w.meanings.map((m) => `${m.pos_ko}. ${m.meaning}`).join(" / ")}</td>
                    <td className="px-3 tabular">{w.day ?? "—"}</td>
                    <td className="px-3 text-[13px]">{w.category ?? "—"}</td>
                    <td className="px-3">
                      <LevelMeter level={w.status.level} />
                    </td>
                    <td className={cn("px-3 tabular", w.status.wrong_count > 0 && "text-danger")}>{w.status.wrong_count}</td>
                    <td className="max-w-40 truncate px-3 text-xs text-muted-foreground" title={w.memo ?? ""}>
                      {w.memo}
                    </td>
                    <td className="px-3">
                      <div className="flex justify-end gap-0.5">
                        <Button size="icon" variant="ghost" aria-label="상세" title="상세" onClick={() => setDetail(w.id)}>
                          <Info />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label="수정"
                          title="수정"
                          onClick={async () => {
                            try {
                              setEditing(await api.get<WordFull>(`/api/words/${w.id}`));
                            } catch (e) {
                              toast.error(errorMessage(e));
                            }
                          }}
                        >
                          <Pencil />
                        </Button>
                        {w.archived ? (
                          <>
                            <Button size="icon" variant="ghost" aria-label="보관 해제" title="보관 해제" onClick={() => act.mutate({ id: w.id, action: "restore" })}>
                              <ArchiveRestore />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="text-danger"
                              aria-label="영구 삭제"
                              title="영구 삭제 (시험 기록이 없는 단어만)"
                              onClick={async () => {
                                if (await confirm({ title: `'${w.word}'을(를) 영구 삭제할까요?`, description: "되돌릴 수 없습니다. 시험 기록이 있는 단어는 삭제되지 않습니다.", confirmLabel: "영구 삭제", destructive: true }))
                                  act.mutate({ id: w.id, action: "delete" });
                              }}
                            >
                              <Trash2 />
                            </Button>
                          </>
                        ) : (
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label="보관"
                            title="보관"
                            onClick={async () => {
                              if (await confirm({ title: `'${w.word}'을(를) 보관할까요?`, description: "학습 목록과 출제에서 제외됩니다. 학습 이력과 과거 시험 기록은 유지되며 언제든 보관을 해제할 수 있습니다.", confirmLabel: "보관" }))
                                act.mutate({ id: w.id, action: "archive" });
                            }}
                          >
                            <Archive />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pages > 1 && (
            <div className="mt-3 flex items-center justify-center gap-2 text-sm">
              <Button size="sm" variant="outline" disabled={f.page <= 1} onClick={() => upd({ page: f.page - 1 })}>
                이전
              </Button>
              <span className="tabular text-muted-foreground">
                {f.page} / {pages}
              </span>
              <Button size="sm" variant="outline" disabled={f.page >= pages} onClick={() => upd({ page: f.page + 1 })}>
                다음
              </Button>
            </div>
          )}
        </>
      )}
      <WordDetailDialog
        wordId={detail}
        onClose={() => setDetail(null)}
        onEdit={(w) => {
          setDetail(null);
          setEditing(w);
        }}
      />
      {editing && <WordForm open word={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function Duplicates() {
  const q = useQuery({ queryKey: ["duplicates"], queryFn: () => api.get<{ groups: { key: string; words: { id: number; word: string; number: number | null; day: number | null }[] }[] }>("/api/words/duplicates") });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  return (
    <div className="space-y-3">
      <p className="text-[13px] text-muted-foreground">
        완전히 같은 단어는 등록 단계에서 차단됩니다. 여기서는 악센트·공백·하이픈만 다른 <b>중복 의심</b> 단어를 보여줍니다 (예: résumé / resume는 뜻이 다를 수 있으므로 직접 확인하세요).
      </p>
      {q.data!.groups.length === 0 ? (
        <EmptyState title="중복 의심 어휘가 없습니다" />
      ) : (
        q.data!.groups.map((g) => (
          <div key={g.key} className="rounded-md border border-border px-4 py-2.5 text-sm">
            {g.words.map((w) => (
              <span key={w.id} className="mr-4">
                <b>{w.word}</b> <span className="text-muted-foreground">#{pad3(w.number)} · DAY {w.day ?? "—"}</span>
              </span>
            ))}
          </div>
        ))
      )}
      <Button variant="outline" size="sm" onClick={() => q.refetch()}>
        다시 검사
      </Button>
    </div>
  );
}
