import { createFileRoute } from "@tanstack/react-router";
import { HistoryPage } from "../components/HistoryPage";

export const Route = createFileRoute("/_chat/history")({
  validateSearch: (raw: Record<string, unknown>) =>
    raw.archived === true ? { archived: true } : {},
  component: HistoryRoute,
});

function HistoryRoute() {
  return <HistoryPage archivedOnly={Route.useSearch().archived === true} />;
}
