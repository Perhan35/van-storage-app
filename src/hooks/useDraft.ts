import { useCallback, useState } from "react";

// What a form holds while its sheet is open. It starts over each time the
// sheet opens, and knows whether anything differs from how it started: putting
// a value back counts as no change. `T` has to be plain data (it is compared as
// JSON).
export function useDraft<T extends object>(open: boolean, makeInitial: () => T) {
  const [state, setState] = useState(() => {
    const initial = makeInitial();
    return { open, initial, draft: initial };
  });

  let { initial, draft } = state;
  if (open !== state.open) {
    // Adjusted while rendering, so the sheet never shows the previous
    // contents for a frame. When closing, the contents stay until it is gone.
    if (open) {
      initial = makeInitial();
      draft = initial;
    }
    setState({ open, initial, draft });
  }

  const patch = useCallback((change: Partial<T>) => {
    setState((s) => ({ ...s, draft: { ...s.draft, ...change } }));
  }, []);

  return { draft, initial, patch, dirty: JSON.stringify(draft) !== JSON.stringify(initial) };
}
