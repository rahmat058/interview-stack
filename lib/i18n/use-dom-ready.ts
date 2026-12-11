"use client";

import { useEffect, useRef, useState } from "react";

export function useDomReady(delay = 600): boolean {
  const [ready, setReady] = useState(false);
  const readyRef = useRef(false);

  useEffect(() => {
    if (readyRef.current) return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const markReady = () => {
      if (cancelled) return;
      readyRef.current = true;
      setReady(true);
    };

    const schedule = () => {
      timer = setTimeout(markReady, delay);
    };

    if (document.readyState === "complete") {
      schedule();
    } else {
      window.addEventListener("load", schedule, { once: true });
    }

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      window.removeEventListener("load", schedule);
    };
  }, [delay]);

  return ready;
}
