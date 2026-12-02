import { describe, expect, it, vi } from "vite-plus/test";

import {
  HTML_RENDER_IDLE_MS,
  injectHtmlRenderBootstrap,
  readHtmlRenderImageRequest,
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
  const animation = (playState: string) => {
    const entry = {
      playState,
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
  const animations = { running: animation("running"), finished: animation("finished") };
  const svgs = { running: svg(false), pausedByPage: svg(true) };
  const window = {
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
    requestAnimationFrame: (callback: FrameRequestCallback) => {
      frames.set(++frameId, callback);
      return frameId;
    },
    cancelAnimationFrame: (id: number) => void frames.delete(id),
    addEventListener: (type: string, listener: (event: unknown) => void) =>
      void listeners.push({ type, listener }),
  };
  const document = {
    getElementById: () => null,
    getAnimations: () => Object.values(animations),
    querySelectorAll: (selector: string) => (selector === "svg" ? Object.values(svgs) : []),
  };
  const script = /<script>([\s\S]*?)<\/script>/.exec(injectHtmlRenderBootstrap("<p>x</p>"))![1]!;
  new Function("window", "document", script)(window, document);
  return {
    window,
    animations,
    svgs,
    paint: () => {
      const due = [...frames];
      frames.clear();
      for (const [, callback] of due) callback(0);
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
    let frames = 0;
    let ticks = 0;
    const loop = () => {
      frames += 1;
      page.window.requestAnimationFrame(loop);
    };
    page.window.requestAnimationFrame(loop);
    page.window.setInterval(() => (ticks += 1), 1000);

    page.paint();
    vi.advanceTimersByTime(HTML_RENDER_IDLE_MS - 1);
    page.paint();
    expect([frames, ticks]).toEqual([2, 9]);

    vi.advanceTimersByTime(1);
    page.paint();
    page.paint();
    vi.advanceTimersByTime(5000);
    expect([frames, ticks]).toEqual([2, 9]);

    page.input("pointermove", false);
    page.paint();
    vi.advanceTimersByTime(1000);
    expect([frames, ticks]).toEqual([2, 9]);

    page.input("keydown");
    page.paint();
    expect(frames).toBe(3);
    page.paint();
    vi.advanceTimersByTime(1000);
    expect([frames, ticks]).toEqual([4, 10]);

    vi.advanceTimersByTime(HTML_RENDER_IDLE_MS);
    page.paint();
    expect(frames).toBe(4);
  });

  it("cancels frames and clears intervals handed out while running or idle", () => {
    using page = bootPage();
    const ran: Array<string> = [];
    const heldId = page.window.requestAnimationFrame(() => ran.push("held"));
    const runningInterval = page.window.setInterval(() => ran.push("running interval"), 20_000);
    vi.advanceTimersByTime(HTML_RENDER_IDLE_MS);
    page.paint();

    const idleId = page.window.requestAnimationFrame(() => ran.push("requested while idle"));
    const idleInterval = page.window.setInterval(() => ran.push("idle interval"), 1000);
    page.window.cancelAnimationFrame(heldId);
    page.window.cancelAnimationFrame(idleId);
    page.window.clearInterval(runningInterval);
    page.window.clearInterval(idleInterval);
    page.window.requestAnimationFrame(() => ran.push("kept"));

    page.input("pointerdown");
    page.paint();
    vi.advanceTimersByTime(HTML_RENDER_IDLE_MS);
    expect(ran).toEqual(["kept"]);
  });

  it("pauses running CSS animations and SVG timelines while idle and resumes only those", () => {
    using page = bootPage();
    vi.advanceTimersByTime(HTML_RENDER_IDLE_MS);
    expect(page.animations.running.pause).toHaveBeenCalledOnce();
    expect(page.animations.finished.pause).not.toHaveBeenCalled();
    expect(page.svgs.running.pauseAnimations).toHaveBeenCalledOnce();
    expect(page.svgs.pausedByPage.pauseAnimations).not.toHaveBeenCalled();

    page.input("wheel", false);
    expect(page.animations.running.play).not.toHaveBeenCalled();

    page.input("wheel");
    expect(page.animations.running.play).toHaveBeenCalledOnce();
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
