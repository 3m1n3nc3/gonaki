"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Page } from "./types";
import { errorText } from "./util";

/** Loads data once its inputs are known, reloads on demand, and ignores answers to superseded requests. */
export function useLoad<T>(load: (() => Promise<T>) | null, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);

  const run = useCallback(async () => {
    if (!load) return;

    const mine = ++generation.current;
    try {
      const result = await load();
      if (mine !== generation.current) return;

      setData(result);
      setError(null);
    } catch (e) {
      if (mine === generation.current) setError(errorText(e));
    } finally {
      if (mine === generation.current) setLoaded(true);
    }
  }, deps);

  useEffect(() => {
    run();
  }, [run]);

  return { data, loaded, error, reload: run, setData, generation };
}

/** Loads the first page of a list, and appends the next page on demand. */
export function usePaged<T>(load: (beforeId?: number) => Promise<Page<T>>, deps: unknown[]) {
  const list = useLoad(() => load(), deps);

  const more = async () => {
    const current = list.data;
    if (!current?.next_before_id) return;

    const mine = list.generation.current;
    const next = await load(current.next_before_id);
    if (mine !== list.generation.current) return;

    list.setData({ items: [...current.items, ...next.items], next_before_id: next.next_before_id });
  };

  return { ...list, more };
}

/** A positive whole number from the page's query string: undefined until read after hydration, null when absent. */
export function useQueryInt(name: string): number | null | undefined {
  const [value, setValue] = useState<number | null | undefined>(undefined);

  useEffect(() => {
    const parsed = Number(new URLSearchParams(location.search).get(name));
    setValue(Number.isInteger(parsed) && parsed > 0 ? parsed : null);
  }, [name]);

  return value;
}
