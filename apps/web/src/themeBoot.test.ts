// @effect-diagnostics nodeBuiltinImport:off - reads the stylesheet from disk.
import * as NodeFS from "node:fs";

import { APP_THEME_COLORS, type ThemeAppearance } from "@aprende/shared/themePalettes";
import { describe, expect, it } from "vite-plus/test";

import indexHtml from "../index.html?raw";
import { THEME_APPEARANCE_MODE_STORAGE_KEY } from "./hooks/useTheme";

const bootScript = (() => {
  const match = indexHtml.match(/<script>([\s\S]*?)<\/script>/);
  if (!match?.[1]) throw new Error("Could not find the inline boot script in index.html");
  return match[1];
})();

function runBootScript(options: {
  storedMode?: string | undefined;
  storageThrows?: boolean | undefined;
  prefersDark: boolean;
}) {
  const classes = new Set<string>();
  const meta = {
    content: null as string | null,
    setAttribute(_name: string, value: string) {
      this.content = value;
    },
  };
  const documentElement = {
    classList: {
      toggle: (name: string, force: boolean) => {
        if (force) classes.add(name);
        else classes.delete(name);
      },
    },
    style: { backgroundColor: "" },
  };
  const fakeDocument = {
    documentElement,
    querySelectorAll: (selector: string) => (selector === 'meta[name="theme-color"]' ? [meta] : []),
  };
  const fakeWindow = {
    localStorage: {
      getItem: (key: string): string | null => {
        if (options.storageThrows) throw new Error("storage blocked");
        return key === THEME_APPEARANCE_MODE_STORAGE_KEY ? (options.storedMode ?? null) : null;
      },
    },
    matchMedia: () => ({ matches: options.prefersDark }),
  };

  new Function("window", "document", bootScript)(fakeWindow, fakeDocument);

  return {
    isDark: classes.has("dark"),
    backgroundColor: documentElement.style.backgroundColor,
    metaContent: meta.content,
  };
}

describe("index.html boot script", () => {
  it.each([
    { storedMode: undefined, prefersDark: false, expected: "dark" },
    { storedMode: "system", prefersDark: false, expected: "light" },
    { storedMode: undefined, prefersDark: true, expected: "dark" },
    { storedMode: "system", prefersDark: true, expected: "dark" },
    { storedMode: "light", prefersDark: true, expected: "light" },
    { storedMode: "dark", prefersDark: false, expected: "dark" },
    { storedMode: "bogus", prefersDark: true, expected: "dark" },
    { storageThrows: true, prefersDark: true, expected: "dark" },
  ] as const)(
    "paints the $expected palette for mode $storedMode with OS dark $prefersDark",
    ({ expected, ...options }) => {
      const boot = runBootScript(options);
      expect(boot.isDark).toBe(expected === "dark");
      expect(boot.backgroundColor).toBe(APP_THEME_COLORS[expected].chrome);
      expect(boot.metaContent).toBe(APP_THEME_COLORS[expected].chrome);
    },
  );
});

// Vitest drops CSS, so `?raw` comes back empty here.
const indexCss = NodeFS.readFileSync(new URL("./index.css", import.meta.url), "utf8");

// index.css carries a copy of the palette: light at the block's top level, dark under @variant dark.
function stylesheetPalette(appearance: ThemeAppearance): Record<string, string> {
  const start = indexCss.indexOf('html[data-theme-id="axon"] {\n  --app-theme-canvas');
  const darkStart = indexCss.indexOf("@variant dark {", start);
  const block =
    appearance === "light"
      ? indexCss.slice(start, darkStart)
      : indexCss.slice(darkStart, indexCss.indexOf("\n  }\n}", darkStart));
  return Object.fromEntries(
    Array.from(block.matchAll(/^\s*--([\w-]+): (#[0-9a-f]{6});$/gm), (match) => [
      match[1],
      match[2],
    ]),
  );
}

const cssVariable = (role: string) =>
  role === "terminalSelection"
    ? "app-theme-terminal-selection-background"
    : `app-theme-${role.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;

function contrast(foreground: string, background: string) {
  const luminance = (hex: string) => {
    const [r = 0, g = 0, b = 0] = [1, 3, 5].map((index) => {
      const channel = Number.parseInt(hex.slice(index, index + 2), 16) / 255;
      return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [lighter, darker] = [luminance(foreground), luminance(background)].toSorted(
    (a, b) => b - a,
  );
  return (lighter! + 0.05) / (darker! + 0.05);
}

describe.each(["light", "dark"] as const)("the %s palette", (appearance) => {
  const colors = APP_THEME_COLORS[appearance];
  const stylesheet = stylesheetPalette(appearance);

  it("matches its copy in index.css", () => {
    const copied = Object.fromEntries(
      Object.keys(colors).map((role) => [role, stylesheet[cssVariable(role)]]),
    );
    expect(copied).toEqual(colors);
  });

  it("keeps reading text and labels at WCAG AA on their surfaces", () => {
    const pairs = {
      ink: [colors.text, colors.surface],
      mutedInk: [colors.mutedForeground, colors.surface],
      accentText: [colors.accent, colors.surface],
      textOnAccent: [colors.messageActionForeground, colors.messageAction],
      selected: [colors.accentForeground, colors.accent],
      actionHover: [colors.messageActionForeground, colors.messageActionHover],
      mutedOnCanvas: [colors.mutedForeground, colors.canvas],
      wrongPick: [stylesheet["wrong-pick"] ?? "", colors.surface],
      wrongPickOnItsTint: [stylesheet["wrong-pick"] ?? "", stylesheet["wrong-pick-surface"] ?? ""],
      correct: [stylesheet["correct"] ?? "", colors.surface],
      correctOnItsTint: [stylesheet["correct"] ?? "", stylesheet["correct-surface"] ?? ""],
      emphasisOnCanvas: [stylesheet["emphasis"] ?? "", colors.canvas],
      sidebarMutedInk: [colors.sidebarMutedForeground, colors.sidebar],
      sidebarMutedInkOnSelectedRow: [colors.sidebarMutedForeground, colors.sidebarRowSelected],
    } as const;
    for (const [name, [foreground, background]] of Object.entries(pairs)) {
      expect(contrast(foreground, background), name).toBeGreaterThanOrEqual(4.5);
    }
  });
});
