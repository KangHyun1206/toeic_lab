import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Play, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { useConfirm } from "@/components/ConfirmDialog";
import { ErrorState, Loading, PageHeader } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { useSettings } from "@/hooks/useSettings";
import { applyTheme } from "@/hooks/useTheme";
import { api, errorMessage } from "@/services/api";
import type { AppSettings, WordsMeta } from "@/types";
import { formatDate } from "@/utils";
import { englishVoices, speak, speechSupported } from "@/utils/speech";

const schema = z.object({
  target_words: z.number().int().min(1, "목표 어휘량은 1 이상"),
  daily_new_words: z.number().int().min(1).max(1000),
  batch_size: z.number().int().min(5, "학습 묶음은 5개 이상").max(200),
  default_question_count: z.number().int().min(1).max(500),
  en_ko_ratio: z.number().int().min(0).max(100),
  target_accuracy: z.number().int().min(50).max(100),
  review_offsets: z
    .array(z.number().int().positive())
    .min(2, "복습 주기는 2개 이상")
    .refine((a) => a.every((x, i) => i === 0 || x > a[i - 1]), "복습 주기는 증가하는 숫자여야 합니다"),
});

export function SettingsPage() {
  const qc = useQueryClient();
  const { settings, query } = useSettings();
  const { confirm, dialog } = useConfirm();
  const [form, setForm] = useState<Record<string, string>>({});
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const meta = useQuery({ queryKey: ["words-meta"], queryFn: () => api.get<WordsMeta>("/api/words/meta") });
  const backups = useQuery({ queryKey: ["backups"], queryFn: () => api.get<{ items: { name: string; size: number; created_at: string }[]; dir: string }>("/api/backups") });

  useEffect(() => {
    if (!query.data) return;
    const s = query.data;
    setForm({
      target_words: String(s.target_words),
      daily_new_words: String(s.daily_new_words),
      batch_size: String(s.batch_size),
      default_question_count: String(s.default_question_count),
      en_ko_ratio: String(s.en_ko_ratio),
      target_accuracy: String(s.target_accuracy),
      review_offsets: s.review_offsets.join(", "),
    });
  }, [query.data]);

  useEffect(() => {
    if (!speechSupported()) return;
    const load = () => setVoices(englishVoices());
    load();
    window.speechSynthesis.addEventListener("voiceschanged", load);
    return () => window.speechSynthesis.removeEventListener("voiceschanged", load);
  }, []);

  const patch = useMutation({
    mutationFn: (p: Partial<AppSettings>) => api.patch<AppSettings>("/api/settings", p),
    onSuccess: (s, p) => {
      qc.setQueryData(["settings"], s);
      if ("batch_size" in p || "review_offsets" in p) qc.invalidateQueries();
      if (!("theme" in p) && !("speech_rate" in p) && !("speech_voice" in p)) toast.success("설정을 저장했습니다.");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const saveLearning = () => {
    const parsed = schema.safeParse({
      target_words: Number(form.target_words),
      daily_new_words: Number(form.daily_new_words),
      batch_size: Number(form.batch_size),
      default_question_count: Number(form.default_question_count),
      en_ko_ratio: Number(form.en_ko_ratio),
      target_accuracy: Number(form.target_accuracy),
      review_offsets: (form.review_offsets ?? "").split(/[,\s]+/).filter(Boolean).map(Number),
    });
    if (!parsed.success) return toast.error(parsed.error.issues[0].message);
    patch.mutate(parsed.data);
  };

  const backup = useMutation({
    mutationFn: () => api.post<{ name: string }>("/api/backup"),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["backups"] });
      toast.success(`백업을 만들었습니다: ${r.name}`);
      const a = document.createElement("a");
      a.href = `/api/backups/${r.name}`;
      a.download = r.name;
      a.click();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const restore = useMutation({
    mutationFn: (file: File) => {
      const fd = new FormData();
      fd.append("file", file);
      return api.upload<{ words: number; tests: number; pre_restore_backup: string }>("/api/restore", fd);
    },
    onSuccess: (r) => {
      toast.success(`복원 완료: 어휘 ${r.words}개, 테스트 ${r.tests}개. 복원 전 데이터는 ${r.pre_restore_backup}에 백업했습니다.`, { duration: 8000 });
      qc.invalidateQueries();
    },
    onError: (e) => toast.error(errorMessage(e), { duration: 8000 }),
  });

  const deleteSample = useMutation({
    mutationFn: () => api.del<{ deleted: number }>("/api/sample"),
    onSuccess: (r) => {
      toast.success(`예시 데이터 ${r.deleted}개와 관련 학습 기록을 삭제했습니다.`);
      qc.invalidateQueries();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (query.isLoading) return <Loading />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;

  const num = (k: string, label: string, hint?: string, extra?: React.InputHTMLAttributes<HTMLInputElement>) => (
    <Field label={label} hint={hint}>
      <Input type="number" value={form[k] ?? ""} onChange={(e) => setForm({ ...form, [k]: e.target.value })} {...extra} />
    </Field>
  );

  return (
    <>
      <PageHeader title="설정" />
      {dialog}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="학습 목표 · 테스트" />
          <CardContent>
            <div className="grid gap-4 sm:grid-cols-2">
              {num("target_words", "목표 어휘량", undefined, { min: 1 })}
              {num("daily_new_words", "일일 신규 어휘 목표", undefined, { min: 1 })}
              {num("batch_size", "학습 묶음 크기", "변경하면 DAY별 묶음이 다시 구성됩니다 (학습 기록 유지)", { min: 5 })}
              {num("default_question_count", "기본 테스트 문항 수", undefined, { min: 1 })}
              {num("en_ko_ratio", "영한 출제 비율 (%)", `한영 ${100 - Number(form.en_ko_ratio || 0)}%`, { min: 0, max: 100, step: 10 })}
              {num("target_accuracy", "목표 정답률 (%)", undefined, { min: 50, max: 100 })}
              <Field label="복습 주기 (최초 학습일 기준 일수)" hint="예: 1, 3, 7, 14, 30 — 변경 시 모든 복습 일정을 다시 계산합니다" className="sm:col-span-2">
                <Input value={form.review_offsets ?? ""} onChange={(e) => setForm({ ...form, review_offsets: e.target.value })} />
              </Field>
            </div>
            <div className="mt-4 flex justify-end">
              <Button onClick={saveLearning} disabled={patch.isPending}>
                저장
              </Button>
            </div>
          </CardContent>
        </Card>

        <div className="space-y-5">
          <Card>
            <CardHeader title="화면 · 발음" />
            <CardContent className="space-y-4">
              <Field label="테마">
                <Segmented
                  ariaLabel="테마"
                  value={settings.theme}
                  onChange={(t) => {
                    applyTheme(t);
                    patch.mutate({ theme: t });
                  }}
                  options={[
                    { value: "light", label: "라이트" },
                    { value: "dark", label: "다크" },
                    { value: "system", label: "시스템" },
                  ]}
                />
              </Field>
              {speechSupported() ? (
                <>
                  <Field label={`발음 재생 속도 (${settings.speech_rate.toFixed(1)}x)`}>
                    <input
                      aria-label="발음 재생 속도"
                      type="range"
                      min={0.5}
                      max={1.5}
                      step={0.1}
                      value={settings.speech_rate}
                      onChange={(e) => qc.setQueryData(["settings"], { ...settings, speech_rate: Number(e.target.value) })}
                      onMouseUp={(e) => patch.mutate({ speech_rate: Number((e.target as HTMLInputElement).value) })}
                      onKeyUp={(e) => patch.mutate({ speech_rate: Number((e.target as HTMLInputElement).value) })}
                      className="w-64 accent-[var(--primary)]"
                    />
                  </Field>
                  <Field label="발음 음성" hint={voices.length === 0 ? "이 PC에 설치된 영어 음성을 찾지 못했습니다. Windows 설정 → 시간 및 언어 → 음성에서 영어 음성을 추가할 수 있습니다." : "PC에 설치된 로컬 음성만 사용합니다 (인터넷 불필요)."}>
                    <div className="flex gap-2">
                      <Select value={settings.speech_voice ?? ""} onChange={(e) => patch.mutate({ speech_voice: e.target.value || null })}>
                        <option value="">기본 영어 음성</option>
                        {voices.map((v) => (
                          <option key={v.name} value={v.name}>
                            {v.name} ({v.lang})
                          </option>
                        ))}
                      </Select>
                      <Button variant="outline" onClick={() => speak("The applicant submitted a résumé.", { rate: settings.speech_rate, voice: settings.speech_voice })}>
                        <Play /> 미리 듣기
                      </Button>
                    </div>
                  </Field>
                </>
              ) : (
                <p className="text-[13px] text-muted-foreground">이 브라우저는 음성 합성(Web Speech API)을 지원하지 않습니다.</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader title="데이터 백업 · 복원" description="SQLite 온라인 백업 API로 실행 중에도 일관된 백업을 만듭니다." />
            <CardContent className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => backup.mutate()} disabled={backup.isPending}>
                  <Download /> 백업 만들기 · 다운로드
                </Button>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".db,.sqlite,.sqlite3"
                  className="hidden"
                  data-testid="restore-file"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (!f) return;
                    if (
                      await confirm({
                        title: "백업 파일로 복원할까요?",
                        description: `'${f.name}'의 데이터로 현재 데이터를 교체합니다. 파일을 먼저 검증하고, 복원 직전의 현재 데이터는 자동으로 백업됩니다.`,
                        confirmLabel: "복원",
                        destructive: true,
                      })
                    )
                      restore.mutate(f);
                  }}
                />
                <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={restore.isPending}>
                  <Upload /> 백업 파일로 복원
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">백업 폴더: {backups.data?.dir}</p>
              {(backups.data?.items.length ?? 0) > 0 && (
                <ul className="max-h-40 divide-y divide-border overflow-y-auto rounded border border-border text-[13px]">
                  {backups.data!.items.slice(0, 20).map((b) => (
                    <li key={b.name} className="flex items-center justify-between px-3 py-1.5">
                      <span className="truncate">{b.name}</span>
                      <span className="flex shrink-0 items-center gap-3 text-xs text-muted-foreground">
                        {(b.size / 1024).toFixed(0)}KB · {formatDate(b.created_at)}
                        <a className="text-primary hover:underline" href={`/api/backups/${b.name}`} download>
                          다운로드
                        </a>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {(meta.data?.sample_count ?? 0) > 0 && (
            <Card>
              <CardHeader title="예시 데이터" description={`기능 검증용 예시 어휘 ${meta.data!.sample_count}개가 등록되어 있습니다.`} />
              <CardContent>
                <Button
                  variant="destructive"
                  onClick={async () => {
                    if (await confirm({ title: "예시 데이터를 삭제할까요?", description: "예시 어휘와 그 어휘의 학습·테스트 기록이 삭제됩니다. 실제 학습 데이터는 영향받지 않습니다. 필요하면 먼저 백업하세요.", confirmLabel: "삭제", destructive: true }))
                      deleteSample.mutate();
                  }}
                >
                  예시 데이터 삭제
                </Button>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
