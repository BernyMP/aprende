import { createFileRoute, redirect } from "@tanstack/react-router";

// Setup used to be a wizard here; the start screen now carries it, and old links land there.
export const Route = createFileRoute("/welcome")({
  beforeLoad: () => {
    throw redirect({ to: "/", replace: true });
  },
});
