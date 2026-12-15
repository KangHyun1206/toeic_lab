import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FileUp, Plus, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Checkbox, Textarea } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { api, errorMessage } from "@/services/api";
import type { ImportPreview } from "@/types";
import { cn } from "@/utils";
import { WordForm } from "./WordForm";

type Method = "file" | "json" | "markdown" | "csv" | "single";

const JSON_EXAMPLE = `[
  {
    "number": 2,
    "word": "applicant",
    "phonetic": "/ˈæplɪkənt/",
    "day": 1,
    "category": "인사 및 채용",
    "meanings": [{ "partOfSpeech": "noun", "meaning": "지원자", "acceptedAnswers": ["지원자", "신청자"] }],
    "acceptedSpellings": ["applicant"],
    "collocations": [{ "phrase": "qualified applicant", "meaning": "자격을 갖춘 지원자" }],
    "relatedWords": [{ "word": "apply", "type": "derivative" }],
    "examples": [{ "sentence": "All applicants must submit a résumé.", "translation": "모든 지원자는 이력서를 제출해야 한다." }],
    "source": "사용자 제공 어휘 데이터"
  }
]`;
const MD_EXAMPLE = `| 번호 | 단어 | 발음기호 | 품사·뜻 | 연어·관련 어휘 |
|---|---|---|---|---|
| 001 | apply | /əˈplaɪ/ | 동. 지원하다, 적용하다 | apply for a job |`;
const CSV_EXAMPLE = `number,word,phonetic,day,category,meaning,acceptedAnswers,collocations,derivatives,example,exampleTranslation
2,applicant,/ˈæplɪkənt/,1,인사 및 채용,명. 지원자,지원자;신청자,qualified applicant=자격을 갖춘 지원자,apply;application,All applicants must submit a résumé.,모든 지원자는 이력서를 제출해야 한다.`;

const STATUS_META = {
  new: { label: "신규", variant: "primary" as const },
  update: { label: "수정 예정", variant: "warning" as const },
  unchanged: { label: "중복(동일)", variant: "default" as const },
  invalid: { label: "오류", variant: "danger" as const },
};

export function ImportPanel() {
  const qc = useQueryClient();
  const [method, setMethod] = useState<Method>("file");
  const [text, setText] = useState("");
  const [loaded, setLoaded] = useState<{ format: "json" | "csv" | "markdown"; text: string; name?: string } | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [onDup, setOnDup] = useState<"skip" | "update">("skip");
  const [skipInvalid, setSkipInvalid] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const reset = () => {
    setPreview(null);
    setLoaded(null);
  };

  const previewText = useMutation({
    mutationFn: (body: { format: string; text: string }) => api.post<ImportPreview>("/api/words/import/preview", body),
    onSuccess: (p, body) => {
      setPreview(p);
      setLoaded({ format: body.format as "json", text: body.text });
    },
    onError: (e) => {
      setPreview(null);
      toast.error(errorMessage(e));
    },
  });

  const previewFile = useMutation({
    mutationFn: (file: File) => {
      const fd = new FormData();
      fd.append("file", file);
      return api.upload<ImportPreview>("/api/words/import/file/preview", fd);
    },
    onSuccess: (p, file) => {
      setPreview(p);
      setLoaded({ format: p.format!, text: p.text!, name: file.name });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const commit = useMutation({
    mutationFn: () => api.post<{ created: number; updated: number; skipped: number }>("/api/words/import", { format: loaded!.format, text: loaded!.text, on_duplicate: onDup, skip_invalid: skipInvalid }),
    onSuccess: (r) => {
      toast.success(`가져오기 완료: 신규 ${r.created}개, 수정 ${r.updated}개, 건너뜀 ${r.skipped}개`);
      qc.invalidateQueries();
      reset();
      setText("");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const fmt = method === "json" ? "json" : method === "markdown" ? "markdown" : "csv";
  const example = method === "json" ? JSON_EXAMPLE : method === "markdown" ? MD_EXAMPLE : CSV_EXAMPLE;
  const blocked = !!preview && preview.invalid > 0 && !skipInvalid;

  return (
    <div className="space-y-5">
      <Card>
        <CardContent className="space-y-4 pt-4">
          <Segmented<Method>
            ariaLabel="가져오기 방식"
            value={method}
            onChange={(m) => {
              setMethod(m);
              reset();
            }}
            options={[
              { value: "file", label: "파일 업로드" },
              { value: "json", label: "JSON 붙여넣기" },
              { value: "markdown", label: "Markdown 표" },
              { value: "csv", label: "CSV 붙여넣기" },
              { value: "single", label: "개별 입력" },
            ]}
          />
          {method === "file" && (
            <div className="flex flex-wrap items-center gap-3">
              <input
                ref={fileRef}
                type="file"
                accept=".json,.csv,.md,.markdown,.txt"
                className="hidden"
                data-testid="import-file"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) previewFile.mutate(f);
                  e.target.value = "";
                }}
              />
              <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={previewFile.isPending}>
                <FileUp /> 파일 선택 (JSON · CSV · MD)
              </Button>
              {loaded?.name && <span className="text-[13px] text-muted-foreground">{loaded.name}</span>}
              <span className="text-xs text-muted-foreground">UTF-8 권장 · 최대 10MB · data/vocabulary 폴더에 원본 보관 권장</span>
            </div>
          )}
          {(method === "json" || method === "markdown" || method === "csv") && (
            <div className="space-y-2">
              <Textarea
                aria-label="가져올 데이터"
                rows={10}
                className="font-mono text-[12.5px]"
                value={text}
                placeholder={example}
                onChange={(e) => {
                  setText(e.target.value);
                  setPreview(null);
                }}
              />
              <div className="flex gap-2">
                <Button onClick={() => previewText.mutate({ format: fmt, text })} disabled={!text.trim() || previewText.isPending}>
                  미리보기 · 검증
                </Button>
                <Button variant="ghost" onClick={() => setText(example)}>
                  예시 형식 넣기
                </Button>
              </div>
            </div>
          )}
          {method === "single" && (
            <div className="flex items-center gap-3">
              <Button onClick={() => setFormOpen(true)}>
                <Plus /> 단어 직접 입력
              </Button>
              <span className="text-[13px] text-muted-foreground">한 단어씩 입력합니다. 이미 등록된 단어는 추가되지 않습니다.</span>
              {formOpen && <WordForm open onClose={() => setFormOpen(false)} />}
            </div>
          )}
        </CardContent>
      </Card>

      {preview && (
        <Card>
          <CardHeader title="가져오기 미리보기" description="아직 저장되지 않았습니다. 확인 후 '가져오기 실행'을 누르세요." />
          <CardContent className="space-y-4">
            <div className="grid grid-cols-3 gap-2 text-sm md:grid-cols-6" data-testid="import-summary">
              <Summary label="전체" value={preview.total} />
              <Summary label="신규" value={preview.new} />
              <Summary label="중복" value={preview.duplicates} />
              <Summary label="기존 단어 수정" value={preview.updates} tone="warning" />
              <Summary label="유효하지 않음" value={preview.invalid} tone={preview.invalid ? "danger" : undefined} />
              <Summary label="필수 필드 누락" value={preview.missing_required} tone={preview.missing_required ? "danger" : undefined} />
            </div>
            <div className="flex flex-wrap items-center gap-5 text-sm">
              <span className="text-[13px] font-medium">중복 단어 처리</span>
              <label className="inline-flex items-center gap-1.5">
                <input type="radio" name="dup" checked={onDup === "skip"} onChange={() => setOnDup("skip")} className="accent-[var(--primary)]" /> 건너뛰기
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input type="radio" name="dup" checked={onDup === "update"} onChange={() => setOnDup("update")} className="accent-[var(--primary)]" /> 기존 데이터 업데이트 (학습 이력 유지)
              </label>
              {preview.invalid > 0 && <Checkbox label="오류 항목은 제외하고 가져오기" checked={skipInvalid} onChange={(e) => setSkipInvalid(e.target.checked)} />}
            </div>
            <div className="max-h-80 overflow-y-auto rounded-md border border-border">
              <table className="w-full text-[13px]">
                <thead className="sticky top-0 bg-surface text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">행</th>
                    <th className="px-3 py-2 font-medium">단어</th>
                    <th className="px-3 py-2 font-medium">상태</th>
                    <th className="px-3 py-2 font-medium">오류</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.items.map((it) => (
                    <tr key={it.index} className={cn("border-t border-border", it.status === "invalid" && "bg-danger-soft/50")}>
                      <td className="px-3 py-1.5 tabular text-muted-foreground">{it.index}</td>
                      <td className="px-3 py-1.5">{it.word ?? <span className="text-muted-foreground">(없음)</span>}</td>
                      <td className="px-3 py-1.5">
                        <Badge variant={STATUS_META[it.status].variant}>{STATUS_META[it.status].label}</Badge>
                      </td>
                      <td className="px-3 py-1.5 text-danger">{it.errors.join(" · ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-end gap-2">
              {blocked && <span className="text-[13px] text-danger">오류 항목이 있어 실행할 수 없습니다. 데이터를 수정하거나 '오류 항목 제외'를 선택하세요.</span>}
              <Button variant="outline" onClick={reset}>
                취소
              </Button>
              <Button onClick={() => commit.mutate()} disabled={blocked || commit.isPending || preview.total === 0}>
                <Upload /> 가져오기 실행
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function Summary({ label, value, tone }: { label: string; value: number; tone?: "warning" | "danger" }) {
  return (
    <div className="rounded border border-border px-3 py-2">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn("text-lg font-semibold tabular", tone === "warning" && value > 0 && "text-warning", tone === "danger" && "text-danger")}>{value}</div>
    </div>
  );
}
