/** Shared helpers for the automation scripts (plain fetch, no extra dependencies). */
export const BASE = process.env.API_BASE ?? "http://localhost:8080";
export const API = `${BASE}/api`;

export function arg(name: string, fallback?: string): string | undefined {
  const hit = process.argv.slice(2).find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return fallback;
  return hit.includes("=") ? hit.split("=").slice(1).join("=") : "true";
}
export const num = (name: string, fallback: number) => Number(arg(name, String(fallback)));
export const flag = (name: string, fallback = false) => { const v = arg(name); return v === undefined ? fallback : v !== "false"; };
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function call<T = any>(path: string, opts: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<{ status: number; body: T; servedBy: string | null }> {
  const res = await fetch(`${API}${path}`, {
    method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
    headers: { ...(opts.body !== undefined ? { "content-type": "application/json" } : {}), ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}), ...opts.headers },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as T, servedBy: res.headers.get("x-served-by") };
}

export async function login(email: string, password = "demo1234") {
  const r = await call<{ token: string; user: { id: string } }>("/auth/login", { body: { email, password } });
  if (r.status !== 200) throw new Error(`Login failed for ${email}: ${JSON.stringify(r.body)}`);
  return r.body;
}

export async function createBots(adminToken: string, count: number, prefix: string) {
  const r = await call<{ bots: Array<{ id: string; email: string; token: string }> }>("/dev/bot-users", { token: adminToken, body: { count, prefix } });
  if (r.status !== 200) throw new Error(`Could not create bots: ${JSON.stringify(r.body)}`);
  return r.body.bots;
}

export async function createDemoAuction(sellerToken: string, opts: { durationSeconds: number; startingPrice?: number; reservePrice?: number | null; title?: string }) {
  const r = await call<{ auction: { id: string; endTime: string; currentPrice: number } }>("/dev/demo-auction", { token: sellerToken, body: { withReserve: opts.reservePrice !== null, ...opts } });
  if (r.status !== 201) throw new Error(`Could not create auction: ${JSON.stringify(r.body)}`);
  return r.body.auction;
}

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function increment(price: number) { return price < 1000 ? 10 : price < 5000 ? 50 : price < 10000 ? 100 : price < 50000 ? 250 : 500; }

export const line = (c = "─") => console.log(c.repeat(64));
export const ok = (cond: boolean) => (cond ? "PASS" : "FAIL");
