import { createFileRoute } from "@tanstack/react-router";

import { KnowledgePage, type KnowledgeSearch } from "../components/learning/KnowledgePage";

export const Route = createFileRoute("/_chat/knowledge")({
  validateSearch: (raw: Record<string, unknown>): KnowledgeSearch => ({
    ...(raw.view === "due" || raw.view === "deleted" ? { view: raw.view } : {}),
    ...(typeof raw.subject === "string" && raw.subject !== "" ? { subject: raw.subject } : {}),
    ...(raw.layout === "atlas" || raw.layout === "list" ? { layout: raw.layout } : {}),
  }),
  component: KnowledgeRoute,
});

function KnowledgeRoute() {
  return <KnowledgePage {...Route.useSearch()} />;
}
