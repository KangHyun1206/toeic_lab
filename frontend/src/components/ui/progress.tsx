import { cn } from "@/utils";

export function Progress({ value, className, tone = "primary", label }: { value: number; className?: string; tone?: "primary" | "success" | "warning"; label?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div
      role="progressbar"
      aria-valuenow={Math.round(v)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-muted", className)}
    >
      <div
        className={cn("h-full", tone === "primary" && "bg-primary", tone === "success" && "bg-success", tone === "warning" && "bg-warning")}
        style={{ width: `${v}%` }}
      />
    </div>
  );
}
