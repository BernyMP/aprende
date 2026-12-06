import { describe, expect, it } from "vite-plus/test";

import { cn } from "./utils";

describe("cn", () => {
  it("keeps a background color next to a composer seam background image", () => {
    expect(cn("dark:before:bg-transparent dark:before:bg-composer-seam-below")).toBe(
      "dark:before:bg-transparent dark:before:bg-composer-seam-below",
    );
  });

  it("keeps a text color next to a named font size", () => {
    expect(cn("text-kicker text-muted-foreground")).toBe("text-kicker text-muted-foreground");
    expect(cn("text-display-sm text-foreground")).toBe("text-display-sm text-foreground");
  });
});
