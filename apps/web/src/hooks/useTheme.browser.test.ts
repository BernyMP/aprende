import { expect, it } from "vite-plus/test";

import { getThemeSnapshot, setAppearanceMode, THEME_APPEARANCE_MODE_STORAGE_KEY } from "./useTheme";

it("remembers an explicit System appearance across a dark-first boot", () => {
  using _restore = {
    [Symbol.dispose]: () => void setAppearanceMode("dark"),
  };
  setAppearanceMode("dark");
  expect(localStorage.getItem(THEME_APPEARANCE_MODE_STORAGE_KEY)).toBe("dark");
  expect(document.documentElement.classList.contains("dark")).toBe(true);

  setAppearanceMode("system");
  expect(localStorage.getItem(THEME_APPEARANCE_MODE_STORAGE_KEY)).toBe("system");
  expect(getThemeSnapshot().appearanceMode).toBe("system");
});
