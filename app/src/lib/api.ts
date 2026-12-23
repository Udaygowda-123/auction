/**
 * API client. In Docker everything is served from one origin (Nginx on :8080), so the default
 * is same-origin "/api". For `next dev` set NEXT_PUBLIC_API_ORIGIN=http://localhost:8080.
 */
export const API_ORIGIN = process.env.NEXT_PUBLIC_API_ORIGIN ?? "";
const TOKEN_KEY = "auction-token";

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string, readonly body?: unknown) { super(message); }
}

export function getToken(): string | null {
  return typeof window === "undefined" ? null : window.localStorage.getItem(TOKEN_KEY);
}
export function setToken(token: string | null) {
  if (typeof window === "undefined") return;
  if (token) window.localStorage.setItem(TOKEN_KEY, token);
  else window.localStorage.removeItem(TOKEN_KEY);
}

export async function api<T>(path: string, options: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
  const token = getToken();
  let response: Response;
  try {
    response = await fetch(`${API_ORIGIN}/api${path}`, {
      method: options.method ?? (options.body !== undefined ? "POST" : "GET"),
      headers: {
        ...(options.body !== undefined ? { "content-type": "application/json" } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      cache: "no-store",
    });
  } catch {
    throw new ApiError("Cannot reach the server. Check your connection.", 0, "network");
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const details = Array.isArray(payload?.details) && payload.details.length ? `: ${payload.details.map((d: { message: string }) => d.message).join(", ")}` : "";
    throw new ApiError(`${payload?.error ?? `Request failed (${response.status})`}${details}`, response.status, payload?.code, payload);
  }
  return payload as T;
}
