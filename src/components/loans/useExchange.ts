import { useCallback, useEffect, useMemo, useRef } from "react";

// One attempt at reaching the other phone. Starting another one, closing the
// sheet or leaving the screen ends it: everything it opened is closed, and what
// it still had to say is ignored.
export type ExchangeRun = {
  alive: () => boolean;
  // Runs when the attempt ends, or at once if it already has.
  onEnd: (close: () => void) => void;
};

export function useExchange() {
  const current = useRef<{ alive: boolean; closers: (() => void)[] } | null>(null);

  const end = useCallback(() => {
    const run = current.current;
    current.current = null;
    if (!run) return;
    run.alive = false;
    for (const close of run.closers.reverse()) {
      try {
        close();
      } catch (e) {
        console.warn("Closing an exchange failed", e);
      }
    }
  }, []);

  const begin = useCallback((): ExchangeRun => {
    end();
    const run = { alive: true, closers: [] as (() => void)[] };
    current.current = run;
    return {
      alive: () => run.alive,
      onEnd: (close) => {
        if (run.alive) run.closers.push(close);
        else close();
      },
    };
  }, [end]);

  useEffect(() => end, [end]);

  return useMemo(() => ({ begin, end }), [begin, end]);
}
