import { useState } from "react";

/** A field that saves when it loses focus (or on Enter); a new saved value replaces the draft. */
export function useDraft(value: string) {
  const [state, setState] = useState({ saved: value, draft: value });
  if (state.saved !== value) setState({ saved: value, draft: value });
  const draft = state.saved === value ? state.draft : value;
  return [draft, (next: string) => setState({ saved: value, draft: next })] as const;
}
