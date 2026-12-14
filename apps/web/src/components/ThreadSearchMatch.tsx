import {
  findSearchTokenRanges,
  splitSearchText,
  type SearchRange,
} from "@aprende/shared/paletteSearch";

import { learnerSearchSnippet } from "./ThreadSearchMatch.logic";

/** `text` with each range in semibold foreground. */
function HighlightedSearchText(props: { text: string; ranges: ReadonlyArray<SearchRange> }) {
  if (props.ranges.length === 0) return props.text;
  return splitSearchText(props.text, props.ranges).map((part) =>
    part.highlighted ? (
      <mark className="bg-transparent font-semibold text-foreground" key={part.start}>
        {part.text}
      </mark>
    ) : (
      part.text
    ),
  );
}

export function ThreadSearchMatchExcerpt(props: {
  match: {
    readonly source: "user" | "assistant";
    readonly snippet: string;
    readonly query: string;
  };
}) {
  const isUser = props.match.source === "user";
  const snippet = learnerSearchSnippet(props.match.snippet);
  return (
    <span className="truncate text-xs text-muted-foreground/85">
      <span className={isUser ? "text-info-foreground" : "text-foreground"}>
        {isUser ? "You:" : "Tutor:"}
      </span>{" "}
      <HighlightedSearchText
        text={snippet}
        ranges={findSearchTokenRanges(snippet, props.match.query)}
      />
    </span>
  );
}
