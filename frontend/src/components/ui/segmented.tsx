import { cn } from "@/utils";

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className,
  ariaLabel,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: React.ReactNode }[];
  className?: string;
  ariaLabel?: string;
}) {
  return (
    <div role="tablist" aria-label={ariaLabel} className={cn("inline-flex w-fit rounded-md border border-border bg-surface p-0.5", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "h-7 rounded px-3 text-[13px] text-muted-foreground transition-colors",
            value === o.value && "bg-background text-foreground font-medium shadow-[0_0_0_1px_var(--border)]",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
