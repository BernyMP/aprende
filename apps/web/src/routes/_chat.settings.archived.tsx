import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_chat/settings/archived")({
  beforeLoad: () => {
    throw redirect({ to: "/history", search: { archived: true }, replace: true });
  },
});
