import { useCallback, useEffect, useRef, useState } from "react";

export class ApiFailure extends Error {
  readonly status: number;
  readonly code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const SESSION_ENDED = "slot:session-ended";
export const PLAN_ENDED = "slot:plan-ended";

export async function api<T>(path: string, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" = "GET", body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, method === "GET" ? undefined : { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
  } catch {
    throw new ApiFailure(0, "No internet. Check your connection and try again.", "offline");
  }
  const data = (await response.json().catch(() => null)) as (T & { error?: string; code?: string }) | null;
  if (response.ok && data !== null) return data;
  if (response.status === 401) window.dispatchEvent(new Event(SESSION_ENDED));
  if (response.status === 402) window.dispatchEvent(new Event(PLAN_ENDED));
  throw new ApiFailure(response.status, data?.error ?? "Something went wrong. Please try again.", data?.code);
}

export const messageOf = (error: unknown) => (error instanceof ApiFailure ? error.message : "Something went wrong. Please try again.");

export interface Loaded<T> { data: T | null; error: string | null; reload: () => Promise<void> }

/** Loads a path, keeps showing the last data while refreshing, and ignores answers that arrive after the path changed. */
export function useApi<T>(path: string | null, refreshMs?: number): Loaded<T> {
  const [state, setState] = useState<{ path: string | null; data: T | null; error: string | null }>({ path: null, data: null, error: null });
  const current = useRef(path);
  current.current = path;
  const reload = useCallback(async () => {
    if (path === null) return;
    try {
      const data = await api<T>(path);
      if (current.current === path) setState({ path, data, error: null });
    } catch (error) {
      if (current.current === path) setState((previous) => ({ path, data: previous.path === path ? previous.data : null, error: messageOf(error) }));
    }
  }, [path]);
  useEffect(() => {
    void reload();
    const refresh = () => { if (document.visibilityState === "visible") void reload(); };
    document.addEventListener("visibilitychange", refresh);
    const timer = refreshMs ? setInterval(refresh, refreshMs) : undefined;
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      clearInterval(timer);
    };
  }, [reload, refreshMs]);
  return state.path === path ? { data: state.data, error: state.error, reload } : { data: null, error: null, reload };
}

/** Runs one action at a time, so a double tap can't send it twice. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const run = useCallback(async (action: () => Promise<void>, onError: (message: string, error: unknown) => void) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await action();
    } catch (error) {
      onError(messageOf(error), error);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);
  return { busy, run };
}
