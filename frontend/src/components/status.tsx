import { CircleCheck, CircleDot, CircleHelp, CircleX, Repeat, TriangleAlert } from "lucide-react";
import type { Verdict } from "@/types";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/utils";

export const VERDICT_META: Record<Verdict, { label: string; variant: "success" | "warning" | "danger" | "default"; Icon: typeof CircleCheck }> = {
  correct: { label: "정답", variant: "success", Icon: CircleCheck },
  partial: { label: "부분 정답", variant: "warning", Icon: CircleDot },
  wrong: { label: "오답", variant: "danger", Icon: CircleX },
  dont_know: { label: "모름", variant: "default", Icon: CircleHelp },
};

export function VerdictBadge({ verdict }: { verdict: Verdict | null | undefined }) {
  if (!verdict) return <span className="text-muted-foreground">—</span>;
  const m = VERDICT_META[verdict];
  return (
    <Badge variant={m.variant}>
      <m.Icon /> {m.label}
    </Badge>
  );
}

export function ReviewBadge({ label = "복습" }: { label?: string }) {
  return (
    <Badge variant="warning">
      <Repeat /> {label}
    </Badge>
  );
}

export function NeedsReviewBadge() {
  return (
    <Badge variant="warning">
      <TriangleAlert /> 검토 필요
    </Badge>
  );
}

export const LEVEL_LABELS = ["미학습", "취약", "학습 중", "익숙함", "숙달"];

/** 4-dot meter + text, so level is never color-only. */
export function LevelMeter({ level, compact }: { level: number; compact?: boolean }) {
  const tone = level === 1 ? "bg-danger" : level === 4 ? "bg-success" : "bg-primary";
  return (
    <span className="inline-flex items-center gap-1.5" title={`숙련도 L${level} ${LEVEL_LABELS[level]}`}>
      <span className="inline-flex gap-0.5" aria-hidden>
        {[1, 2, 3, 4].map((i) => (
          <span key={i} className={cn("h-2.5 w-1.5 rounded-[1px]", i <= level ? tone : "bg-muted border border-border")} />
        ))}
      </span>
      {!compact && <span className={cn("whitespace-nowrap text-xs", level === 1 ? "text-danger" : "text-muted-foreground")}>{LEVEL_LABELS[level]}</span>}
      {compact && <span className="sr-only">{LEVEL_LABELS[level]}</span>}
    </span>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: "danger" | "warning" | "success" }) {
  return (
    <div className="rounded-md border border-border px-4 py-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div
        className={cn(
          "mt-1 text-xl font-semibold tabular",
          tone === "danger" && "text-danger",
          tone === "warning" && "text-warning",
          tone === "success" && "text-success",
        )}
      >
        {value}
      </div>
      {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}
