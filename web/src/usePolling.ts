import { useEffect, useEffectEvent, useState } from "react";

interface Snapshot<T> {
  key: string;
  revision: number;
  data: T | null;
  error: string;
}

// One active request per resource. Changes of key may never show a previous fund.
export function usePolling<T>(key: string, load: (signal: AbortSignal) => Promise<T>,
  interval: number | ((data: T) => number), revision = 0, active = true) {
  const [snapshot, setSnapshot] = useState<Snapshot<T>>();
  const request = useEffectEvent(load);
  const delay = useEffectEvent((data: T | null) =>
    typeof interval === "number" ? interval : data ? interval(data) : 30_000);

  useEffect(() => {
    if (!key || !active) return;
    let disposed = false;
    let pending: AbortController | undefined;
    let timer: number | undefined;
    async function poll() {
      window.clearTimeout(timer);
      if (disposed || document.hidden || pending) return;
      const controller = new AbortController();
      pending = controller;
      let data: T | null = null;
      try {
        data = await request(controller.signal);
        if (!disposed) setSnapshot({ key, revision, data, error: "" });
      } catch (error) {
        if (!disposed) setSnapshot(old => ({ key, revision, data: old?.key === key ? old.data : null,
          error: error instanceof Error ? error.message : "更新失败" }));
      } finally {
        pending = undefined;
        if (!disposed && !document.hidden && delay(data)) timer = window.setTimeout(poll, delay(data));
      }
    }
    if (!document.hidden || delay(null)) void poll();
    if (delay(null)) document.addEventListener("visibilitychange", poll);
    return () => {
      disposed = true;
      pending?.abort();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [key, revision, active]);
  const current = snapshot?.key === key ? snapshot : null;
  return { data: current?.data ?? null, error: current?.error ?? "",
    loading: Boolean(key && !current), refreshing: Boolean(key && current?.revision !== revision) };
}
