import { type KeyboardEvent, type SyntheticEvent, useEffect } from "react";
import { observeResize } from "~/lib/observeResize";

const ANSWER_CONTROL =
  'textarea:not(:disabled), input:not(:disabled), [role="radio"], [role="checkbox"], [data-answer-control]:not(:disabled)';

const within = (rect: DOMRect, box: Pick<DOMRect, "top" | "bottom">) =>
  rect.top >= box.top && rect.bottom <= box.bottom;

/**
 * The first answer control of the card waiting in `threadId`, when it is wholly on screen: inside
 * every list that scrolls it and clear of the composer that overlays the timeline. Null otherwise,
 * so focus never scrolls the conversation to reach a card.
 */
function waitingCardControl(threadId: string): HTMLElement | null {
  const card = [
    ...document.querySelectorAll<HTMLElement>(`[data-waiting-card="${CSS.escape(threadId)}"]`),
  ].find((element) => element.checkVisibility() && !element.closest("[inert]"));
  const control = [...(card?.querySelectorAll<HTMLElement>(ANSWER_CONTROL) ?? [])].find(
    (element) => element.tabIndex >= 0,
  );
  if (control === undefined) return null;
  const rect = control.getBoundingClientRect();
  if (rect.height === 0 || !within(rect, { top: 0, bottom: window.innerHeight })) return null;
  for (let element = control.parentElement; element; element = element.parentElement) {
    const { overflowY } = getComputedStyle(element);
    if (
      (overflowY === "auto" || overflowY === "scroll") &&
      !within(rect, element.getBoundingClientRect())
    )
      return null;
  }
  const composer = document.querySelector("[data-chat-composer-form]")?.getBoundingClientRect();
  return composer !== undefined && rect.bottom > composer.top && rect.top < composer.bottom
    ? null
    : control;
}

const COMPOSER_EDITOR = '[data-testid="composer-editor"]';

const composerHasDraft = () =>
  (document.querySelector(COMPOSER_EDITOR)?.textContent ?? "").trim() !== "";

/** Where focus goes when the learner returns to the window: the card, unless a draft is waiting. */
export function waitingCardOnReturn(threadId: string): HTMLElement | null {
  return composerHasDraft() ? null : waitingCardControl(threadId);
}

export const isInWaitingCard = (element: Element | null) =>
  element?.closest("[data-waiting-card]") != null;

const isEmptyComposerFocused = (element: Element | null) => {
  const editor = element?.closest(COMPOSER_EDITOR);
  return editor != null && (editor.textContent ?? "").trim() === "";
};

// The thread whose waiting card may still take first focus: it just opened, or its card just
// arrived. The timeline renders after the thread opens and scrolls to its end after measuring the
// card, so the card claims focus when it resizes or scrolls into view; the learner's first key,
// click or wheel withdraws the offer.
let offeredThreadId: string | null = null;
// Only an opening brings its card up; one that arrives mid-session is read from the top.
let offerLands = false;

const LEARNER_ACTIONS = ["keydown", "pointerdown", "wheel"] as const;

const retake = () => {
  if (offeredThreadId !== null) takeOfferedFocus(offeredThreadId);
};

/** Ends the offer: the learner acted, the card took focus, or the thread closed. */
export const withdrawFirstFocus = () => {
  offeredThreadId = null;
  offerLands = false;
  for (const type of LEARNER_ACTIONS) window.removeEventListener(type, withdrawFirstFocus, true);
  window.removeEventListener("scroll", retake, true);
};

const offerFocus = (threadId: string, lands: boolean) => {
  withdrawFirstFocus();
  offeredThreadId = threadId;
  offerLands = lands;
  for (const type of LEARNER_ACTIONS) window.addEventListener(type, withdrawFirstFocus, true);
  window.addEventListener("scroll", retake, true);
};

/** Offers first focus to the waiting card of a thread that just opened. */
export const offerFirstFocus = (threadId: string) => offerFocus(threadId, true);

const focusIsFree = () => {
  const active = document.activeElement;
  if (composerHasDraft()) return false;
  return active === null || active === document.body || isEmptyComposerFocused(active);
};

/** Moves first focus from the untouched composer to the thread's waiting card, once. */
export function takeOfferedFocus(threadId: string) {
  if (offeredThreadId !== threadId || !focusIsFree()) return;
  const control = waitingCardControl(threadId);
  if (control === null) return;
  withdrawFirstFocus();
  control.focus({ preventScroll: true });
}

/**
 * For a session opened on a card that was already waiting: brings the card up when what led to it
 * has pushed it off screen, then gives it first focus. The learner came back to answer it.
 */
export function landOnWaitingCard(threadId: string, card: HTMLElement) {
  if (offeredThreadId !== threadId || !offerLands || !focusIsFree()) return;
  if (waitingCardControl(threadId) === null) card.scrollIntoView({ block: "start" });
  takeOfferedFocus(threadId);
}

/**
 * A card that arrives mid-session takes focus as one a session opens on does, so its pick keys
 * work. `cardKey` names what is asked: a new question, or the next one of a sequence.
 */
export function useArrivingCardFocus(threadId: string, cardKey: string | null) {
  // oxlint-disable-next-line aprende/no-unreasoned-state-sync -- moves DOM focus to the card once it is in the document
  useEffect(() => {
    if (cardKey === null) return;
    // An opening's offer stands: it also brings the card up.
    if (offeredThreadId !== threadId) offerFocus(threadId, false);
    takeOfferedFocus(threadId);
  }, [threadId, cardKey]);
}

// The answer grows with the text. Only follow a learner editing or resuming a draft.
// Keep the field visible if a short window cannot fit it and the submit button together.
function keepSubmitInReach({ target, currentTarget }: SyntheticEvent<HTMLFormElement>) {
  if (!(target instanceof HTMLTextAreaElement) || !target.value) return;
  const panel = currentTarget.closest<HTMLElement>("[data-lesson-studio-panel]");
  if (!panel) return;
  requestAnimationFrame(() => {
    if (!target.isConnected || document.activeElement !== target) return;
    const submit = currentTarget.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (!submit) return;
    const viewport = panel.getBoundingClientRect();
    const overflow = submit.getBoundingClientRect().bottom - viewport.bottom;
    if (overflow <= 0) return;
    const room = target.getBoundingClientRect().top - viewport.top;
    if (room >= overflow) panel.scrollTop += Math.min(room, Math.ceil(overflow) + 12);
  });
}

/** Marks a card's answer form while it waits, and lets it claim first focus once laid out. */
export const waitingCardProps = (threadId: string) => ({
  "data-waiting-card": threadId,
  onFocus: keepSubmitInReach,
  onInput: keepSubmitInReach,
  onKeyDown: (event: KeyboardEvent<HTMLFormElement>) => {
    if (
      !(event.target instanceof HTMLTextAreaElement) ||
      event.key !== "Enter" ||
      !(event.metaKey || event.ctrlKey) ||
      event.nativeEvent.isComposing
    )
      return;
    event.preventDefault();
    if (event.repeat) return;
    const submit = event.currentTarget.querySelector<HTMLButtonElement>(
      'button[type="submit"]:enabled',
    );
    if (submit) event.currentTarget.requestSubmit(submit);
  },
  ref: claimFirstFocusOnLayout(threadId),
});

/** The step measures a card before it settles, so the first-focus claim waits for its final size. */
export const claimFirstFocusOnLayout = (threadId: string) => (element: HTMLElement | null) =>
  element === null ? undefined : observeResize(element, () => takeOfferedFocus(threadId));

const FOREIGN_CONTROL =
  'button, a[href], summary, [role="button"], [role="tab"], [role="menuitem"]';

/**
 * Whether a window-level shortcut belongs to the exercise rendered at `root`: the exercise is on
 * screen, no dialog outside it holds the key, and the key does not activate a control elsewhere.
 */
function exerciseOwnsKey(event: globalThis.KeyboardEvent, root: HTMLElement | null) {
  if (event.defaultPrevented || root === null || !root.isConnected) return false;
  if (!root.checkVisibility()) return false;
  const target = event.target instanceof Element ? event.target : null;
  const dialog =
    target?.closest('[role="dialog"], [role="alertdialog"], dialog') ??
    document.querySelector('[aria-modal="true"]');
  if (dialog !== null && !dialog.contains(root)) return false;
  if (target !== null && !root.contains(target) && target.closest(FOREIGN_CONTROL) !== null)
    return false;
  return true;
}

const isEditable = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    target.closest("textarea, input, select, [contenteditable]") !== null);

/**
 * Whether a pick key belongs to the exercise at `root`. Every text field keeps its keys, the empty
 * composer included: a side question may start with "2x", and some picks commit at once.
 */
export function exerciseTakesPickKey(event: globalThis.KeyboardEvent, root: HTMLElement | null) {
  if (event.metaKey || event.ctrlKey || event.altKey || event.repeat || event.isComposing)
    return false;
  if (!exerciseOwnsKey(event, root)) return false;
  return !isEditable(event.target) && !isEditable(document.activeElement);
}
