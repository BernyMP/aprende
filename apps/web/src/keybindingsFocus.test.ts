import { describe, expect, it, vi } from "vite-plus/test";
import type { KeybindingCommand } from "@aprende/contracts";
import {
  compileResolvedKeybindingsConfig,
  DEFAULT_RESOLVED_KEYBINDINGS,
  mergeWithDefaultKeybindings,
} from "@aprende/shared/keybindings";
import { resolveShortcutCommand } from "./keybindings";
import * as editableFocus from "./lib/editableFocus";

function setupFocus() {
  const editor = new EventTarget();
  const other = new EventTarget();
  vi.stubGlobal("document", { activeElement: editor });
  const focus = vi
    .spyOn(editableFocus, "isEditableFocused")
    .mockImplementation((target) => target === editor);
  const canvas = vi.spyOn(editableFocus, "isCanvasEditing").mockReturnValue(false);
  return {
    editor,
    other,
    canvas,
    [Symbol.dispose]() {
      focus.mockRestore();
      canvas.mockRestore();
      vi.unstubAllGlobals();
    },
  };
}

function keydown(target?: EventTarget) {
  return {
    key: "k",
    ctrlKey: true,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    ...(target ? { target } : {}),
  };
}

function bindings(command: KeybindingCommand, when = "!editableFocus") {
  return compileResolvedKeybindingsConfig([{ key: "mod+k", command, when }]);
}

describe("editable shortcut conditions", () => {
  it.each(["commandPalette.toggle", "sidebar.toggle", "thread.next", "thread.jump.1"] as const)(
    "honors !editableFocus for %s without a caller-provided focus context",
    (command) => {
      using focus = setupFocus();
      const rules = bindings(command);

      expect(
        resolveShortcutCommand(keydown(focus.editor), rules, {
          platform: "Linux",
          context: { terminalFocus: false },
        }),
      ).toBeNull();
      expect(resolveShortcutCommand(keydown(focus.other), rules, { platform: "Linux" })).toBe(
        command,
      );
    },
  );

  it("uses the active element when a forwarded shortcut has no target", () => {
    using _focus = setupFocus();
    expect(
      resolveShortcutCommand(keydown(), bindings("commandPalette.toggle"), { platform: "Linux" }),
    ).toBeNull();
  });

  it("honors a positive editableFocus condition", () => {
    using focus = setupFocus();
    const rules = bindings("commandPalette.toggle", "editableFocus");
    expect(resolveShortcutCommand(keydown(focus.editor), rules, { platform: "Linux" })).toBe(
      "commandPalette.toggle",
    );
    expect(resolveShortcutCommand(keydown(focus.other), rules, { platform: "Linux" })).toBeNull();
  });

  it("preserves explicit focus overrides", () => {
    using focus = setupFocus();
    const rules = bindings("commandPalette.toggle");

    expect(
      resolveShortcutCommand(keydown(focus.editor), rules, {
        platform: "Linux",
        context: { editableFocus: false },
      }),
    ).toBe("commandPalette.toggle");
    expect(
      resolveShortcutCommand(keydown(focus.other), rules, {
        platform: "Linux",
        context: { editableFocus: true },
      }),
    ).toBeNull();
  });

  it("keeps shortcuts without an editable-focus condition active while editing", () => {
    using focus = setupFocus();
    expect(
      resolveShortcutCommand(keydown(focus.editor), bindings("commandPalette.toggle", "true"), {
        platform: "Linux",
      }),
    ).toBe("commandPalette.toggle");
  });
});

describe("a focused practice canvas", () => {
  // As an earlier version wrote them into keybindings.json, which later defaults never change.
  const saved = mergeWithDefaultKeybindings(
    compileResolvedKeybindingsConfig([
      { key: "mod+d", command: "diff.toggle", when: "!terminalFocus" },
      { key: "mod+[", command: "navigation.back", when: "!terminalFocus" },
      { key: "mod+shift+]", command: "thread.next" },
      { key: "mod+s", command: "composer.stash", when: "!terminalFocus" },
      { key: "mod+z", command: "thread.undo", when: "!terminalFocus && !editableFocus" },
      { key: "mod+shift+g", command: "composer.branch", when: "!terminalFocus" },
    ]),
  );
  const moved = mergeWithDefaultKeybindings(
    compileResolvedKeybindingsConfig([{ key: "mod+d", command: "thread.pin" }]),
  );
  const press = (key: string, code: string, shiftKey = false, target?: EventTarget) => ({
    ...keydown(target),
    key,
    code,
    shiftKey,
  });

  it.each([
    ["d", "KeyD", false, "diff.toggle"],
    ["[", "BracketLeft", false, "navigation.back"],
    ["]", "BracketRight", false, "navigation.forward"],
    ["{", "BracketLeft", true, "thread.previous"],
    ["}", "BracketRight", true, "thread.next"],
    ["s", "KeyS", false, "composer.stash"],
    ["z", "KeyZ", false, "thread.undo"],
    ["G", "KeyG", true, "composer.branch"],
  ] as const)(
    "keeps %s (%s, shift %s) from the app however the bindings were saved",
    (key, code, shift, command) => {
      using focus = setupFocus();
      focus.canvas.mockImplementation((target) => target === focus.other);
      for (const rules of [DEFAULT_RESOLVED_KEYBINDINGS, saved, moved]) {
        expect(
          resolveShortcutCommand(press(key, code, shift, focus.other), rules, {
            platform: "Linux",
          }),
        ).toBeNull();
      }
      expect(
        resolveShortcutCommand(
          press(key, code, shift, new EventTarget()),
          DEFAULT_RESOLVED_KEYBINDINGS,
          {
            platform: "Linux",
          },
        ),
      ).toBe(command);
    },
  );

  it.each([
    ["mod+z", "z", "KeyZ"],
    ["mod+shift+z", "Z", "KeyZ"],
    ["mod+y", "y", "KeyY"],
    ["mod+a", "a", "KeyA"],
    ["mod+d", "d", "KeyD"],
    ["mod+g", "g", "KeyG"],
    ["mod+shift+g", "G", "KeyG"],
    ["mod+[", "[", "BracketLeft"],
    ["mod+]", "]", "BracketRight"],
    ["mod+shift+[", "{", "BracketLeft"],
    ["mod+shift+]", "}", "BracketRight"],
    ["mod+alt+[", "[", "BracketLeft"],
    ["mod+alt+]", "]", "BracketRight"],
    ["mod+alt+c", "c", "KeyC"],
    ["mod+alt+v", "v", "KeyV"],
    ["mod+shift+arrowup", "ArrowUp", "ArrowUp"],
    ["mod+shift+arrowdown", "ArrowDown", "ArrowDown"],
    ["mod+shift+arrowleft", "ArrowLeft", "ArrowLeft"],
    ["mod+shift+arrowright", "ArrowRight", "ArrowRight"],
    ["mod+c", "c", "KeyC"],
    ["mod+v", "v", "KeyV"],
    ["mod+x", "x", "KeyX"],
    ["mod+=", "=", "Equal"],
    ["mod+-", "-", "Minus"],
    ["mod+0", "0", "Digit0"],
    ["mod+s", "s", "KeyS"],
  ] as const)(
    "keeps %s for the canvas whatever command the app binds to it",
    (key, character, code) => {
      using focus = setupFocus();
      focus.canvas.mockImplementation((target) => target === focus.other);
      const rules = compileResolvedKeybindingsConfig([{ key, command: "diff.toggle" }]);
      const event = (target: EventTarget) => ({
        ...keydown(target),
        key: character,
        code,
        shiftKey: key.includes("shift"),
        altKey: key.includes("alt"),
      });
      expect(resolveShortcutCommand(event(focus.other), rules, { platform: "Linux" })).toBeNull();
      expect(resolveShortcutCommand(event(new EventTarget()), rules, { platform: "Linux" })).toBe(
        "diff.toggle",
      );
    },
  );

  it("keeps a key a user moved another command onto, and leaves the palette its key", () => {
    using focus = setupFocus();
    focus.canvas.mockImplementation((target) => target === focus.other);
    expect(
      resolveShortcutCommand(press("d", "KeyD", false, new EventTarget()), moved, {
        platform: "Linux",
      }),
    ).toBe("thread.pin");
    expect(
      resolveShortcutCommand(press("k", "KeyK", false, focus.other), DEFAULT_RESOLVED_KEYBINDINGS, {
        platform: "Linux",
      }),
    ).toBe("commandPalette.toggle");
  });
});
