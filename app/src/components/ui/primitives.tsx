import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes, InputHTMLAttributes, ReactNode, TextareaHTMLAttributes, SelectHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-2xl border border-line bg-white shadow-card", className)} {...props} />;
}

export const badgeVariants = cva("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap", {
  variants: {
    tone: {
      neutral: "bg-slate-100 text-ink-soft",
      brand: "bg-brand-soft text-brand",
      live: "bg-live-soft text-live",
      win: "bg-win-soft text-win",
      warn: "bg-warn-soft text-warn",
      soon: "bg-soon-soft text-soon",
      ai: "bg-ai-soft text-ai",
      dark: "bg-navy/80 text-white backdrop-blur",
      solidLive: "bg-live text-white",
    },
  },
  defaultVariants: { tone: "neutral" },
});

export function Badge({ tone, className, children }: VariantProps<typeof badgeVariants> & { className?: string; children: ReactNode }) {
  return <span className={cn(badgeVariants({ tone }), className)}>{children}</span>;
}

export function LiveDot({ className }: { className?: string }) {
  return (
    <span className={cn("relative inline-flex h-2 w-2", className)}>
      <span className="absolute inline-flex h-full w-full animate-ping-slow rounded-full bg-current opacity-70" />
      <span className="relative inline-flex h-2 w-2 rounded-full bg-current" />
    </span>
  );
}

const fieldBase = "w-full rounded-xl border border-line bg-white px-3.5 text-sm text-ink placeholder:text-slate-400 transition focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/10 disabled:bg-slate-50";

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(fieldBase, "h-11", className)} {...props} />;
}
export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(fieldBase, "py-3 leading-relaxed", className)} {...props} />;
}
export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn(fieldBase, "h-11 pr-8", className)} {...props} />;
}

export function Field({ label, hint, error, children, className }: { label: string; hint?: ReactNode; error?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn("block space-y-1.5", className)}>
      <span className="text-sm font-semibold text-ink">{label}</span>
      {children}
      {error ? <span className="block text-xs font-medium text-live">{error}</span> : hint ? <span className="block text-xs text-muted">{hint}</span> : null}
    </label>
  );
}

export function Alert({ tone = "neutral", title, children, icon, className }: { tone?: "neutral" | "live" | "win" | "warn" | "soon" | "ai" | "brand"; title?: ReactNode; children?: ReactNode; icon?: ReactNode; className?: string }) {
  const tones = {
    neutral: "border-line bg-slate-50 text-ink-soft",
    brand: "border-indigo-200 bg-brand-soft text-indigo-900",
    live: "border-rose-200 bg-live-soft text-rose-900",
    win: "border-emerald-200 bg-win-soft text-emerald-900",
    warn: "border-amber-200 bg-warn-soft text-amber-900",
    soon: "border-sky-200 bg-soon-soft text-sky-900",
    ai: "border-violet-200 bg-ai-soft text-violet-900",
  };
  return (
    <div className={cn("flex gap-3 rounded-xl border p-3.5 text-sm", tones[tone], className)}>
      {icon && <div className="mt-0.5 shrink-0">{icon}</div>}
      <div className="min-w-0 space-y-0.5">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className="leading-relaxed opacity-90">{children}</div>}
      </div>
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, items, className }: { value: T; onChange: (value: T) => void; items: Array<{ value: T; label: string; count?: number; icon?: ReactNode }>; className?: string }) {
  return (
    <div className={cn("flex gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1", className)}>
      {items.map((item) => (
        <button
          key={item.value}
          onClick={() => onChange(item.value)}
          className={cn(
            "flex items-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-2 text-sm font-semibold transition",
            value === item.value ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink",
          )}
        >
          {item.icon}
          {item.label}
          {item.count != null && <span className={cn("rounded-full px-1.5 text-xs", value === item.value ? "bg-brand-soft text-brand" : "bg-slate-200 text-muted")}>{item.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function EmptyState({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-soft text-brand">{icon}</div>
      <p className="font-semibold text-ink">{title}</p>
      {children && <p className="mt-1 max-w-sm text-sm text-muted">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Stat({ label, value, hint, tone = "neutral", icon }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "neutral" | "live" | "win" | "warn" | "brand" | "ai"; icon?: ReactNode }) {
  const iconTones = { neutral: "bg-slate-100 text-ink-soft", live: "bg-live-soft text-live", win: "bg-win-soft text-win", warn: "bg-warn-soft text-warn", brand: "bg-brand-soft text-brand", ai: "bg-ai-soft text-ai" };
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-muted">{label}</p>
          <p className="mt-1 text-2xl font-bold tabular text-ink">{value}</p>
        </div>
        {icon && <div className={cn("flex h-10 w-10 items-center justify-center rounded-xl", iconTones[tone])}>{icon}</div>}
      </div>
      {hint && <p className="mt-2 text-xs text-muted">{hint}</p>}
    </Card>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-xl bg-slate-200/70", className)} />;
}

export function SectionTitle({ eyebrow, title, description, action }: { eyebrow?: string; title: string; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        {eyebrow && <p className="mb-1 text-xs font-bold uppercase tracking-wider text-brand">{eyebrow}</p>}
        <h2 className="text-2xl font-bold tracking-tight text-ink">{title}</h2>
        {description && <p className="mt-1 max-w-2xl text-sm text-muted">{description}</p>}
      </div>
      {action}
    </div>
  );
}
