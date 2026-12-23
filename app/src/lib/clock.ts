"use client";

import { API_ORIGIN } from "./api";

/**
 * Server-authoritative clock. The countdown never trusts the device clock:
 *   offset = serverTime - midpoint(request sent, response received)   (NTP-style)
 *   serverNow() = deviceNow() + offset
 * The dev "clock skew" setting shifts deviceNow() to simulate a wrong device clock;
 * the offset absorbs it, so the countdown stays identical for every bidder.
 */

const SKEW_KEY = "dev-clock-skew-ms";
type Listener = () => void;

const state = { offset: 0, rtt: 0, synced: false, lastSync: 0, skew: 0 };
const listeners = new Set<Listener>();
let started = false;

if (typeof window !== "undefined") state.skew = Number(window.localStorage.getItem(SKEW_KEY) ?? 0) || 0;

/** The (possibly deliberately wrong) device clock. */
export function deviceNow(): number { return Date.now() + state.skew; }
/** Best estimate of the server's current time. */
export function serverNow(): number { return deviceNow() + state.offset; }
export function clockState() { return { ...state }; }

function emit() { for (const listener of listeners) listener(); }

export function subscribeClock(listener: Listener) {
  listeners.add(listener);
  startClockSync();
  return () => { listeners.delete(listener); };
}

export function setDevClockSkew(ms: number) {
  state.skew = ms;
  window.localStorage.setItem(SKEW_KEY, String(ms));
  void syncClock();
}

async function sample(): Promise<{ offset: number; rtt: number } | null> {
  try {
    const sent = deviceNow();
    const response = await fetch(`${API_ORIGIN}/api/time`, { cache: "no-store" });
    const received = deviceNow();
    const { serverTime } = (await response.json()) as { serverTime: string };
    return { offset: new Date(serverTime).getTime() - (sent + received) / 2, rtt: received - sent };
  } catch {
    return null;
  }
}

/** Take a few samples and keep the one with the smallest round trip (least network noise). */
export async function syncClock() {
  const samples: Array<{ offset: number; rtt: number }> = [];
  for (let i = 0; i < 4; i += 1) {
    const result = await sample();
    if (result) samples.push(result);
  }
  if (!samples.length) return;
  const best = samples.sort((a, b) => a.rtt - b.rtt)[0]!;
  Object.assign(state, { offset: best.offset, rtt: best.rtt, synced: true, lastSync: Date.now() });
  emit();
}

function startClockSync() {
  if (started || typeof window === "undefined") return;
  started = true;
  void syncClock();
  window.setInterval(() => { void syncClock(); }, 30_000);
}
