import { scopedThreadKey } from "@aprende/client-runtime/environment";
import type { ScopedThreadRef } from "@aprende/contracts";
import { Atom } from "effect/reactivity";

// Keep an unfinished attempt through navigation, in the current client registry only.
export function lessonDrafts<A>(empty: A) {
  const drafts = Atom.family((_key: string) =>
    Atom.make(empty).pipe(Atom.setIdleTTL("30 minutes")),
  );
  return (thread: ScopedThreadRef, recordId: string) =>
    drafts(`${scopedThreadKey(thread)}\0${recordId}`);
}
