import { expect, it } from "vite-plus/test";

import { getThemeSnapshot, setAppearanceMode, THEME_APPEARANCE_MODE_STORAGE_KEY } from "./useTheme";

it("stores a chosen color scheme and nothing for the default, so System is never a stored choice", () => {
  using _restore = {
    [Symbol.dispose]: () => void setAppearanceMode("system"),
  };
  setAppearanceMode("dark");
  expect(localStorage.getItem(THEME_APPEARANCE_MODE_STORAGE_KEY)).toBe("dark");
  expect(document.documentElement.classList.contains("dark")).toBe(true);

  setAppearanceMode("system");
  expect(localStorage.getItem(THEME_APPEARANCE_MODE_STORAGE_KEY)).toBeNull();
  expect(getThemeSnapshot().appearanceMode).toBe("system");
});
