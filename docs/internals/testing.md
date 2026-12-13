# Testing

Rules for writing tests, and for asking for them in review. Lint enforces the mechanical ones and its messages name the fix; this page carries the judgment.

## What to test

- Test behavior that can break, such as orchestration and event-sourcing, provider protocol translation, auth and permission guards, persistence and migrations, external-format parsing, race fixes, and the logic a bug fix changed. Leave out tests for what types already guarantee, trivial logic, copy text, smoke runs, mock-call mirrors, callback wiring, and props rendered to static markup.
- Extend before you add. When an existing test or table covers the behavior, add a row or an assertion there. Write a new `it` only when no case fits.
- Test at one layer: the lowest one that fails on `main`. Do not repeat the case in a wrapper test, at each call site, or in web and desktop copies of the same logic.
- In review, ask for a missing test only when it would catch a real regression. Do not ask for one assertion per constant, label, or `switch` case. Flag a new test that breaks the rules above, and name the fix: fold it into the existing case or table, delete it, or keep one layer.
- Backend behavior changes ship with focused tests for that behavior.
- Proof for a bug fix depends on the bug. Logic, data, state, and protocol bugs get a failing test first (the fewest that fail on `main` for that reason, in an existing case of the module's test file where one fits), then the fix. Purely visual bugs (spacing, colour, alignment, a layout shift) get before/after captures as their proof and no test: do not add UI tests for nitpicks, and do not ask for one in review when a capture already shows it. A server-only fix with no visible surface ships the test plus a short runtime transcript.

## Waiting for work

- The server is event-sourced, and side effects run after the command commits. In tests, drain the effect worker (`OrchestrationEffectWorkerV2.drain`) or await the specific persisted event or `Deferred` that marks the milestone. Never wait on sleeps or polling; a test that needs a timeout to pass is wrong, and flaky tests are fixed, not retried. `it.effect` runs on a `TestClock`, so `Effect.sleep` only advances through `TestClock.adjust`; `it.live` is wall-clock and only for subprocess or network fixtures. Lint rejects sleeps, polling loops, wall-clock deltas, frame waits, per-test timeouts and retries, and skips without a `// quarantine: #1234 <why>` line: `aprende/no-real-time-wait-in-tests`, `aprende/no-polling-loop-in-tests`, `aprende/no-wall-clock-in-tests`, `aprende/no-frame-waits-in-browser-tests`, `aprende/no-test-timeout-or-unreasoned-skip`.
- `vi.mock` factories must not spread a real module that pulls in Shiki or the diff workers.

## Web browser tests

- Web browser tests are `*.browser.test.tsx` or `*.browser.test.ts` and render with `await using screen = await render(...)` from `apps/web/test/render.tsx`. `aprende/require-disposable-render` rejects hand-made roots, `act` from React, lifecycle hooks, and `router: false` without a reason.
  - Acquire what the test drives after mounting (fake timers it advances, spies it sets up after mounting) after the render, so it disposes before the unmount. Anything the first render reads comes before it.
  - A helper that renders and then waits or clicks puts the screen in an `AsyncDisposableStack` and `move()`s it out only on success, so a failed wait still unmounts.
  - `rerender` needs a fresh element on every call.
  - No module-level mutable state, except shared mock state that `vi.mock` factories read; a `setup()` call at the top of the test resets it.

  ```tsx
  it("saves on Enter", async () => {
    const onSave = vi.fn();
    using _now = vi.spyOn(Date, "now").mockReturnValue(0);
    await using screen = await render(<TitleEditor onSave={onSave} />, { router: "/threads/1" });
    await userEvent.type(screen.getByRole("textbox"), "Title{Enter}");
    expect(onSave).toHaveBeenCalledWith("Title");
  });
  ```
