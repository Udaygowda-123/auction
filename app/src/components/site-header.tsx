"use client";

import { Gavel, LayoutDashboard, LogOut, Menu, Plus, ShieldCheck, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { dashboardPath, useAuth } from "@/context/auth-context";
import { cn } from "@/lib/utils";
import { Button, ButtonLink } from "./ui/button";

const NAV = [
  { href: "/auctions?status=live", label: "Live now", match: "-" },
  { href: "/auctions?status=scheduled", label: "Upcoming", match: "-" },
  { href: "/auctions?status=ended", label: "Results", match: "-" },
  { href: "/guide", label: "How it works", match: "/guide" },
];

export function Logo({ light = false }: { light?: boolean }) {
  return (
    <Link href="/" className="flex items-center gap-2.5">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-md shadow-indigo-500/30">
        <Gavel className="h-5 w-5" />
      </span>
      <span className={cn("text-lg font-extrabold tracking-tight", light ? "text-white" : "text-ink")}>
        Bid<span className="text-brand">Live</span>
      </span>
    </Link>
  );
}

const ROLE_STYLE = { bidder: "bg-sky-100 text-sky-700", seller: "bg-violet-100 text-violet-700", admin: "bg-amber-100 text-amber-800" };

export function SiteHeader() {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  const links = (
    <>
      {NAV.map((item) => (
        <Link key={item.href} href={item.href} onClick={() => setOpen(false)} className={cn("rounded-lg px-3 py-2 text-sm font-semibold transition hover:bg-slate-100 hover:text-ink", pathname.startsWith(item.match) ? "text-ink" : "text-muted")}>
          {item.label}
        </Link>
      ))}
    </>
  );

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-white/85 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-8">
          <Logo />
          <nav className="hidden items-center gap-1 md:flex">{links}</nav>
        </div>
        <div className="hidden items-center gap-2 md:flex">
          {user ? (
            <>
              {user.role === "seller" && <ButtonLink href="/dashboard/seller/new" variant="ai" size="sm"><Plus className="h-4 w-4" /> Sell with AI</ButtonLink>}
              <ButtonLink href={dashboardPath(user.role)} variant="secondary" size="sm">
                {user.role === "admin" ? <ShieldCheck className="h-4 w-4" /> : <LayoutDashboard className="h-4 w-4" />}
                Dashboard
              </ButtonLink>
              <div className="ml-2 flex items-center gap-2 border-l border-line pl-3">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-slate-700 to-slate-900 text-xs font-bold text-white">{user.name.slice(0, 1).toUpperCase()}</div>
                <div className="leading-tight">
                  <p className="text-sm font-semibold text-ink">{user.name}</p>
                  <span className={cn("rounded px-1.5 py-px text-[10px] font-bold uppercase tracking-wide", ROLE_STYLE[user.role])}>{user.role}</span>
                </div>
                <Button variant="ghost" size="icon" aria-label="Log out" onClick={() => { logout(); router.push("/"); }}><LogOut className="h-4 w-4" /></Button>
              </div>
            </>
          ) : (
            <>
              <ButtonLink href="/login" variant="ghost" size="sm">Log in</ButtonLink>
              <ButtonLink href="/register" size="sm">Create account</ButtonLink>
            </>
          )}
        </div>
        <button className="rounded-lg p-2 md:hidden" onClick={() => setOpen(!open)} aria-label="Menu">{open ? <X /> : <Menu />}</button>
      </div>
      {open && (
        <div className="border-t border-line bg-white px-4 py-3 md:hidden">
          <nav className="flex flex-col">{links}</nav>
          <div className="mt-3 flex gap-2 border-t border-line pt-3">
            {user ? (
              <>
                <ButtonLink href={dashboardPath(user.role)} size="sm" className="flex-1">Dashboard</ButtonLink>
                <Button variant="secondary" size="sm" onClick={() => { logout(); setOpen(false); router.push("/"); }}>Log out</Button>
              </>
            ) : (
              <>
                <ButtonLink href="/login" variant="secondary" size="sm" className="flex-1">Log in</ButtonLink>
                <ButtonLink href="/register" size="sm" className="flex-1">Sign up</ButtonLink>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="mt-20 border-t border-line bg-white">
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-10 sm:px-6 md:flex-row md:items-center md:justify-between">
        <div className="space-y-2">
          <Logo />
          <p className="max-w-md text-sm text-muted">Real-time auctions with AI-assisted listings, a live AI auctioneer and fraud monitoring. Demo project: payments run in Stripe test mode.</p>
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm font-medium text-muted">
          <Link href="/auctions" className="hover:text-ink">Browse</Link>
          <Link href="/guide" className="hover:text-ink">Demo guide</Link>
          <Link href="/register" className="hover:text-ink">Start selling</Link>
        </div>
      </div>
    </footer>
  );
}
