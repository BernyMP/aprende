import { RefreshIcon } from "~/components/ui/refresh-icon";

import {
  ensureClientSettingsHydrated,
  useClientSettingsHydrationStatus,
} from "../hooks/useSettings";
import { Button } from "./ui/button";

/**
 * Holds the app until this device's saved settings are read, so nothing paints with defaults and
 * then shifts. It waits on nothing else: a new learner goes straight to the start screen.
 */
export function SettingsGate({ children }: { readonly children: React.ReactNode }) {
  const status = useClientSettingsHydrationStatus();
  if (status === "ready") return children;
  if (status !== "failed" && status !== "retrying") return null;
  return (
    <main className="flex h-dvh min-h-0 items-center justify-center bg-background px-6 text-foreground">
      <div className="flex max-w-sm flex-col items-center gap-2 text-center">
        <h1 className="text-lg font-semibold">Could not read settings</h1>
        <p className="text-sm text-muted-foreground">Your saved settings could not be loaded.</p>
        <Button
          size="sm"
          variant="outline"
          disabled={status === "retrying"}
          onClick={() => void ensureClientSettingsHydrated().catch(() => undefined)}
        >
          <RefreshIcon refreshing={status === "retrying"} />
          Retry
        </Button>
      </div>
    </main>
  );
}
