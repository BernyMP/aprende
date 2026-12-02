const EDITABLE_SELECTOR = [
  "input",
  "textarea",
  "select",
  '[contenteditable=""]',
  '[contenteditable="true"]',
  '[contenteditable="plaintext-only"]',
  '[role="textbox"]',
].join(",");

/** Includes focused descendants of open shadow roots, whose key events target the host. */
export function isEditableFocused(target: EventTarget | null = document.activeElement): boolean {
  let element = target instanceof Element ? target : null;
  while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
  return element !== null && element.closest(EDITABLE_SELECTOR) !== null;
}

/** Whether keys go to a practice canvas, which hears them after the app. */
export function isCanvasFocused(target: EventTarget | null = document.activeElement): boolean {
  return target instanceof Element && target.closest("[data-practice-canvas]") !== null;
}

/** Whether keys go to a practice canvas the learner can draw on, which keeps its editing keys. */
export function isCanvasEditing(target: EventTarget | null = document.activeElement): boolean {
  return target instanceof Element && target.closest('[data-practice-canvas="edit"]') !== null;
}
