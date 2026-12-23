"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/context/auth-context";
import { api } from "@/lib/api";

export function useWatchlist() {
  const { user } = useAuth();
  const router = useRouter();
  const [ids, setIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!user) { setIds(new Set()); return; }
    api<{ ids: string[] }>("/me/watchlist").then((r) => setIds(new Set(r.ids))).catch(() => undefined);
  }, [user]);

  const toggle = useCallback(async (auctionId: string) => {
    if (!user) { router.push("/login"); return; }
    const watched = ids.has(auctionId);
    setIds((current) => { const next = new Set(current); if (watched) next.delete(auctionId); else next.add(auctionId); return next; });
    try {
      await api(`/me/watchlist/${auctionId}`, { method: watched ? "DELETE" : "POST" });
    } catch {
      setIds((current) => { const next = new Set(current); if (watched) next.add(auctionId); else next.delete(auctionId); return next; });
    }
  }, [ids, user, router]);

  return { ids, toggle };
}
