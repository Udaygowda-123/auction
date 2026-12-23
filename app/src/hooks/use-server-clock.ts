"use client";

import { useEffect, useState } from "react";
import { clockState, deviceNow, serverNow, subscribeClock } from "@/lib/clock";

/** Re-renders every `intervalMs` with the server-synchronised time. */
export function useServerNow(intervalMs = 250) {
  const [now, setNow] = useState(() => serverNow());
  const [info, setInfo] = useState(() => clockState());
  useEffect(() => {
    const unsubscribe = subscribeClock(() => { setInfo(clockState()); setNow(serverNow()); });
    const timer = window.setInterval(() => { setNow(serverNow()); setInfo(clockState()); }, intervalMs);
    return () => { unsubscribe(); window.clearInterval(timer); };
  }, [intervalMs]);
  return { now, deviceNow: deviceNow(), ...info };
}
