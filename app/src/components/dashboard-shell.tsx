import type { ReactNode } from "react";

export function DashboardHeader({ eyebrow, title, description, action }: { eyebrow: string; title: string; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="border-b border-line bg-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-end justify-between gap-4 px-4 py-8 sm:px-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-brand">{eyebrow}</p>
          <h1 className="mt-1 text-3xl font-extrabold tracking-tight">{title}</h1>
          {description && <p className="mt-1 text-muted">{description}</p>}
        </div>
        {action}
      </div>
    </div>
  );
}

export function PageLoading() {
  return <div className="mx-auto max-w-7xl px-4 py-20 text-center text-muted sm:px-6">Loading…</div>;
}
