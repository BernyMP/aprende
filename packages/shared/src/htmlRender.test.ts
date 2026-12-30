import { describe, expect, it, vi } from "vite-plus/test";

import {
  HTML_RENDER_IDLE_MS,
  htmlRenderLabLockMessage,
  htmlRenderLabResetMessage,
  injectHtmlRenderBootstrap,
  readHtmlRenderImageRequest,
  readHtmlRenderLabState,
  readHtmlRenderLinkRequest,
} from "./htmlRender.ts";
import { htmlRenderFromToolItem } from "./toolOutput.ts";

const reference = { attachmentId: "thread-abc-123.html", title: "Chart", height: 420 };

/**
 * Runs the injected bootstrap against a stub page on fake timers. `paint` runs the frames
 * requested so far, as one browser frame does. The page has no theme style, so only the
 * code ahead of the theme bootstrap runs.
 */
function bootPage() {
  vi.useFakeTimers();
  const frames = new Map<number, FrameRequestCallback>();
  let frameId = 0;
  const listeners: Array<{ type: string; listener: (event: unknown) => void }> = [];
  const animation = (playState: string, endTime: number) => {
    const entry = {
      playState,
      effect: { getComputedTiming: () => ({ endTime }) },
      pause: vi.fn(() => void (entry.playState = "paused")),
      play: vi.fn(() => void (entry.playState = "running")),
    };
    return entry;
  };
  const svg = (paused: boolean) => {
    const entry = {
      paused,
      animationsPaused: () => entry.paused,
      pauseAnimations: vi.fn(() => void (entry.paused = true)),
      unpauseAnimations: vi.fn(() => void (entry.paused = false)),
    };
    return entry;
  };
  const animations = {
    endless: animation("running", Infinity),
    oneShot: animation("running", 3000),
    finished: animation("finished", Infinity),
  };
  const svgs = { running: svg(false), pausedByPage: svg(true) };
  const window = {
    innerWidth: 800,
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
    requestAnimationFrame: (callback: FrameRequestCallback) => {
      if (typeof callback !== "function") throw new TypeError("not a function");
      frames.set(++frameId, callback);
      return frameId;
    },
    cancelAnimationFrame: (id: number) => void frames.delete(id),
    addEventListener: (type: string, listener: (event: unknown) => void) =>
      void listeners.push({ type, listener }),
  };
  const document = {
    hidden: false,
    addEventListener: window.addEventListener,
    getElementById: () => null,
    getAnimations: () => Object.values(animations),
    querySelectorAll: (selector: string) => (selector === "svg" ? Object.values(svgs) : []),
  };
  const script = /<script>([\s\S]*?)<\/script>/.exec(injectHtmlRenderBootstrap("<p>x</p>"))![1]!;
  new Function("window", "document", script)(window, document);
  return {
    window,
    document,
    animations,
    svgs,
    paint: (stamp = 0) => {
      const due = [...frames];
      frames.clear();
      for (const [, callback] of due) callback(stamp);
    },
    input: (type: string, isTrusted = true) => {
      for (const entry of listeners) if (entry.type === type) entry.listener({ type, isTrusted });
    },
    [Symbol.dispose]: () => void vi.useRealTimers(),
  };
}

describe("the idle animation guard", () => {
  it("runs frames and intervals for ten seconds after the last input, then holds them until trusted input", () => {
    using page = bootPage();
    const stamps: Array<number> = [];
    const ticks: Array<unknown> = [];
    const loop = (stamp: number) => {
      stamps.push(stamp);
      page.window.requestAnimationFrame(loop);
    };
    page.window.requestAnimationFrame(loop);
    page.window.setInterval(
      function (this: unknown, label: string) {
        ticks.push([label, this !== undefined]);
      },
      1000,
      "tick",
    );

    page.paint(1);
    vi.advanceTimersByTime(5500);
    page.input("pointermove");
    vi.advanceTimersByTime(HTML_RENDER_IDLE_MS - 1);
    page.paint(2);
    expect(stamps).toEqual([1, 2]);
    expect(ticks).toHaveLength(15);
    expect(ticks[0]).toEqual(["tick", true]);

    vi.advanceTimersByTime(1);
    page.paint(3);
    page.paint(4);
    vi.advanceTimersByTime(5000);
    expect(stamps).toEqual([1, 2, 3]);
    expect(ticks).toHaveLength(15);

    page.input("pointermove", false);
    page.paint(5);
    vi.advanceTimersByTime(1000);
    expect(stamps).toEqual([1, 2, 3]);
    expect(ticks).toHaveLength(15);

    page.input("keydown");
    page.paint(6);
    page.paint(7);
    vi.advanceTimersByTime(1000);
    expect(stamps).toEqual([1, 2, 3, 6, 7]);
    expect(ticks).toHaveLength(16);
  });

  it("paints a frame requested while running even when the browser first paints after the deadline", () => {
    using page = bootPage();
    const drawn = vi.fn();
    page.window.requestAnimationFrame(drawn);
    vi.advanceTimersByTime(HTML_RENDER_IDLE_MS * 3);
    page.paint();
    expect(drawn).toHaveBeenCalledOnce();
  });

  it.each([
    { name: "the frame gets a new width", wake: true, width: 640, isTrusted: true },
    { name: "the frame keeps its width", wake: false, width: 800, isTrusted: true },
    {
      name: "the frame keeps a width it got earlier",
      wake: false,
      earlier: 640,
      width: 640,
      isTrusted: true,
    },
    { name: "the page fakes a resize", wake: false, width: 640, isTrusted: false },
  ])("a resize wakes an idle page only when $name", ({ wake, earlier, width, isTrusted }) => {
    using page = bootPage();
    if (earlier !== undefined) {
      page.window.innerWidth = earlier;
      page.input("resize");
    }
    vi.advanceTimersByTime(HTML_RENDER_IDLE_MS);
    const redraw = vi.fn();
    page.window.requestAnimationFrame(redraw);

    page.window.innerWidth = width;
    page.input("resize", isTrusted);
    page.paint();
    expect(redraw).toHaveBeenCalledTimes(wake ? 1 : 0);
  });

  it.each([
    {
      name: "wakes when it finishes loading",
      wake: true,
      event: "load",
      isTrusted: true,
      hidden: false,
    },
    {
      name: "stays idle when it fakes a load",
      wake: false,
      event: "load",
      isTrusted: false,
      hidden: false,
    },
    {
      name: "wakes when it comes into view",
      wake: true,
      event: "visibilitychange",
      isTrusted: true,
      hidden: false,
    },
    {
      name: "stays idle when it goes out of view",
      wake: false,
      event: "visibilitychange",
      isTrusted: true,
      hidden: true,
    },
  ])("an idle page $name", ({ wake, event, isTrusted, hidden }) => {
    using page = bootPage();
    vi.advanceTimersByTime(HTML_RENDER_IDLE_MS);
    const draw = vi.fn();
    page.window.requestAnimationFrame(draw);

    page.document.hidden = hidden;
    page.input(event, isTrusted);
    page.paint();
    expect(draw).toHaveBeenCalledTimes(wake ? 1 : 0);
  });

  it("leaves a call without a function to the browser, which throws", () => {
    using page = bootPage();
    expect(() => page.window.requestAnimationFrame("draw()" as never)).toThrow(TypeError);
  });

  it("cancels frames and clears intervals handed out while running or idle", () => {
    using page = bootPage();
    const ran: Array<string> = [];
    const runningId = page.window.requestAnimationFrame(() => ran.push("requested while running"));
    const runningInterval = page.window.setInterval(() => ran.push("running interval"), 20_000);
    vi.advanceTimersByTime(HTML_RENDER_IDLE_MS);

    const idleId = page.window.requestAnimationFrame(() => ran.push("requested while idle"));
    const idleInterval = page.window.setInterval(() => ran.push("idle interval"), 1000);
    page.window.cancelAnimationFrame(runningId);
    page.window.cancelAnimationFrame(idleId);
    page.window.clearInterval(runningInterval);
    page.window.clearInterval(idleInterval);
    page.window.requestAnimationFrame(() => ran.push("kept"));

    page.paint();
    page.input("pointerdown");
    page.paint();
    vi.advanceTimersByTime(HTML_RENDER_IDLE_MS);
    expect(ran).toEqual(["kept"]);
  });

  it("paints frames that pile up while idle instead of holding them all, and loses none", () => {
    using page = bootPage();
    vi.advanceTimersByTime(HTML_RENDER_IDLE_MS);
    const ran: Array<number> = [];
    for (let i = 0; i < 2000; i++) page.window.requestAnimationFrame(() => ran.push(i));
    page.paint();
    expect(ran.length).toBeGreaterThan(0);
    expect(ran.length).toBeLessThan(2000);

    let redraws = 0;
    let redrawId = 0;
    for (let i = 0; i < 2000; i++) {
      page.window.cancelAnimationFrame(redrawId);
      redrawId = page.window.requestAnimationFrame(() => (redraws += 1));
    }
    page.paint();
    expect(redraws).toBe(0);

    page.input("pointerdown");
    page.paint();
    expect(ran).toHaveLength(2000);
    expect(redraws).toBe(1);
  });

  it("pauses endless CSS animations and SVG timelines while idle and resumes only those", () => {
    using page = bootPage();
    vi.advanceTimersByTime(HTML_RENDER_IDLE_MS);
    expect(page.animations.endless.pause).toHaveBeenCalledOnce();
    expect(page.animations.oneShot.pause).not.toHaveBeenCalled();
    expect(page.animations.finished.pause).not.toHaveBeenCalled();
    expect(page.svgs.running.pauseAnimations).toHaveBeenCalledOnce();
    expect(page.svgs.pausedByPage.pauseAnimations).not.toHaveBeenCalled();

    page.input("wheel", false);
    expect(page.animations.endless.play).not.toHaveBeenCalled();

    page.input("wheel");
    expect(page.animations.endless.play).toHaveBeenCalledOnce();
    expect(page.animations.finished.play).not.toHaveBeenCalled();
    expect(page.svgs.running.unpauseAnimations).toHaveBeenCalledOnce();
    expect(page.svgs.pausedByPage.unpauseAnimations).not.toHaveBeenCalled();
  });
});

describe("injectHtmlRenderBootstrap", () => {
  it("puts the theme ahead of the page's own head content", () => {
    const html =
      "<!doctype html><html><head><style>:root{--background:red}</style></head><body>x</body></html>";
    const injected = injectHtmlRenderBootstrap(html);
    const themeAt = injected.indexOf('<style id="t3-theme">');
    expect(themeAt).toBeGreaterThan(injected.indexOf("<head>"));
    expect(themeAt).toBeLessThan(injected.indexOf(":root{--background:red}"));
    expect(injected).toContain('<meta charset="utf-8">');
    expect(injected).toContain('name="viewport"');
  });

  it("wraps fragments without a head and keeps existing meta tags", () => {
    const fragment =
      '<meta charset="utf-8"><meta name="viewport" content="width=device-width"><p>hi</p>';
    const injected = injectHtmlRenderBootstrap(fragment);
    expect(injected.startsWith("<!doctype html><head>")).toBe(true);
    expect(injected.match(/charset/g)).toHaveLength(1);
    expect(injected.match(/name="viewport"/g)).toHaveLength(1);
    expect(injected.endsWith("<p>hi</p>")).toBe(true);
  });

  it.each(["textarea", "iframe", "plaintext"])("keeps the bootstrap outside %s content", (tag) => {
    const fragment = `<${tag}><head><meta name="viewport"></head></${tag}>`;
    const injected = injectHtmlRenderBootstrap(fragment);
    expect(injected.startsWith("<!doctype html><head>")).toBe(true);
    expect(injected.indexOf('<style id="t3-theme">')).toBeLessThan(injected.indexOf(`<${tag}>`));
    expect(injected).toContain('<meta name="viewport" content="width=device-width');
    expect(injected.endsWith(fragment)).toBe(true);
  });

  it.each([
    '<template><head><meta name="viewport"></head></template>',
    '<template><template>inner</template><head><meta name="viewport"></head></template>',
  ])("keeps the bootstrap outside inert template content: %s", (fragment) => {
    const injected = injectHtmlRenderBootstrap(fragment);
    expect(injected.startsWith("<!doctype html><head>")).toBe(true);
    expect(injected.indexOf('<style id="t3-theme">')).toBeLessThan(injected.indexOf("<template>"));
    expect(injected).toContain('<meta name="viewport" content="width=device-width');
    expect(injected.endsWith(fragment)).toBe(true);
  });

  it("ignores tags written inside comments and scripts", () => {
    const html =
      '<!-- copy <head> and <meta name="viewport"> here --><html><head>' +
      "<script>const tag = '<meta name=\"viewport\">';</script></head><body>x</body></html>";
    const injected = injectHtmlRenderBootstrap(html);
    expect(injected.indexOf('<style id="t3-theme">')).toBeGreaterThan(
      injected.indexOf("<html><head>"),
    );
    expect(injected).toContain('<meta name="viewport" content="width=device-width');
  });
});

describe("readHtmlRenderLinkRequest", () => {
  it("accepts only http(s) URLs in an MCP Apps ui/open-link request", () => {
    const link = (url: unknown, modifiers = {}) => ({
      jsonrpc: "2.0",
      id: 1,
      method: "ui/open-link",
      params: { url, ...modifiers },
    });
    expect(readHtmlRenderLinkRequest(link("https://example.com/a"))).toEqual({
      id: 1,
      url: "https://example.com/a",
      metaKey: false,
      ctrlKey: false,
    });
    expect(
      readHtmlRenderLinkRequest(link("https://example.com/a", { metaKey: true, ctrlKey: "yes" })),
    ).toEqual({ id: 1, url: "https://example.com/a", metaKey: true, ctrlKey: false });
    expect(readHtmlRenderLinkRequest(link("javascript:alert(1)"))).toBeUndefined();
    expect(readHtmlRenderLinkRequest(link("file:///etc/passwd"))).toBeUndefined();
    expect(
      readHtmlRenderLinkRequest({
        jsonrpc: "2.0",
        method: "ui/open-link",
        params: { url: "https://example.com" },
      }),
    ).toBeUndefined();
    expect(
      readHtmlRenderLinkRequest({ type: "t3-html-render-link", url: "https://example.com" }),
    ).toBeUndefined();
  });
});

describe("readHtmlRenderImageRequest", () => {
  it("accepts http(s) and inline image URLs in an open-image notification", () => {
    const image = (params: unknown) => ({
      jsonrpc: "2.0",
      method: "aprende/notifications/open-image",
      params,
    });
    expect(
      readHtmlRenderImageRequest(image({ src: "data:image/png;base64,AA", name: " Chart " })),
    ).toEqual({
      src: "data:image/png;base64,AA",
      name: "Chart",
    });
    expect(readHtmlRenderImageRequest(image({ src: "https://example.com/a.png" }))).toEqual({
      src: "https://example.com/a.png",
      name: "Image",
    });
    expect(readHtmlRenderImageRequest(image({ src: "javascript:alert(1)" }))).toBeUndefined();
    expect(readHtmlRenderImageRequest(image({ src: "data:text/html,<p>" }))).toBeUndefined();
    expect(readHtmlRenderImageRequest(image({ src: "blob:null/1" }))).toBeUndefined();
  });
});

describe("htmlRenderFromToolItem", () => {
  const result = { htmlRender: reference, message: "Rendered above your reply." };

  it("reads the reference from each provider's result envelope", () => {
    for (const [toolName, output] of [
      ["mcp__aprende__html_render", [{ type: "text", text: JSON.stringify(result) }]],
      ["aprende.html_render", { structuredContent: result, content: [] }],
      ["aprende-thread_1_html_render", JSON.stringify(result)],
      ["html_render", result],
    ] as const) {
      expect(htmlRenderFromToolItem({ toolName, output })).toEqual(reference);
    }
  });
});

describe("readHtmlRenderLabState", () => {
  it("parses valid lab state updates and ignores malformed payloads", () => {
    const valid = readHtmlRenderLabState({
      jsonrpc: "2.0",
      method: "aprende/notifications/lab-state",
      params: {
        summary: "  zeta = 1.00 (critically damped)  ",
        values: { zeta: 1, omega: 2.5 },
        checks: [
          { label: "No overshoot", passed: true },
          { label: "", passed: false },
        ],
        autoSolved: true,
      },
    });
    expect(valid).toEqual({
      summary: "zeta = 1.00 (critically damped)",
      valuesJson: JSON.stringify({ zeta: 1, omega: 2.5 }),
      checks: [{ label: "No overshoot", passed: true }],
      autoSolved: true,
    });
    expect(
      readHtmlRenderLabState({
        jsonrpc: "2.0",
        method: "aprende/notifications/lab-state",
        params: { summary: "   " },
      }),
    ).toBeUndefined();
    expect(htmlRenderLabResetMessage().method).toBe("aprende/notifications/lab-reset");
    expect(htmlRenderLabLockMessage(true)).toEqual({
      jsonrpc: "2.0",
      method: "aprende/notifications/lab-lock",
      params: { locked: true },
    });
    expect(injectHtmlRenderBootstrap("<p>hi</p>")).toContain("window.aprendeLab=");
  });
});
