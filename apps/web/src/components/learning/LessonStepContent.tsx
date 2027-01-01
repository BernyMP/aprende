import type { ScopedThreadRef } from "@aprende/contracts";
import { resolveUserMessagePresentation } from "@aprende/client-runtime/user-message";
import { shouldPreserveAssistantLineBreaks } from "@aprende/shared/markdownPipeline";
import type { ComponentProps } from "react";
import { useAssetUrls } from "~/assets/assetUrls";
import { useAssistantMessageText } from "../../state/entities";
import { isImageAttachment, type ChatMessage } from "../../types";
import { selectMessageImageResources } from "../../session-logic";
import ChatMarkdown from "../ChatMarkdown";
import { buildExpandedImagePreview } from "../chat/ExpandedImagePreview";
import { HtmlRenderFrame } from "../chat/HtmlRenderFrame";
import { McpAppFrame } from "../chat/McpAppFrame";
import { AttachmentImage } from "../media/AttachmentImage";
import type { MessagesTimeline } from "../chat/MessagesTimeline";
import type { StepEntry } from "./lessonStep";
import { briefTutorText, readableArithmetic, tutorAllowance } from "./lesson.logic";
import { Button } from "../ui/button";

type TimelineProps = ComponentProps<typeof MessagesTimeline>;
export interface StepContentProps {
  readonly threadRef: ScopedThreadRef;
  readonly markdownCwd: TimelineProps["markdownCwd"];
  readonly onImageExpand: TimelineProps["onImageExpand"];
  readonly onSendAppMessage: TimelineProps["onSendAppMessage"];
  readonly onUseArtifactTemplate: TimelineProps["onUseArtifactTemplate"];
  readonly skills: TimelineProps["skills"];
}

type ProseAllowance = { readonly words: number; readonly lines: number };

/** A provider may split one tutor reply around several tool calls. */
export function stepWithLimits(entries: ReadonlyArray<StepEntry>) {
  const remaining = new Map<ChatMessage["runId"], ProseAllowance | null>();
  return entries.flatMap<{ entry: StepEntry; allowance: ProseAllowance | null }>((entry) => {
    if (entry.kind !== "message" || entry.message.role !== "assistant")
      return { entry, allowance: tutorAllowance };
    const { runId, text } = entry.message;
    const allowance = remaining.has(runId) ? remaining.get(runId) : tutorAllowance;
    if (!allowance && !entry.message.attachments?.length) return [];
    const preview = briefTutorText(text, allowance ?? { words: 0, lines: 0 });
    remaining.set(runId, preview.clipped ? null : preview.remaining);
    return { entry, allowance: allowance ?? null };
  });
}

type StepProps = StepContentProps & {
  readonly allowance?: ProseAllowance | null;
  readonly onFullReply: () => void;
};

export function LessonStepContent({ entry, ...props }: StepProps & { entry: StepEntry }) {
  if (entry.kind === "html-render") {
    return (
      <HtmlRenderFrame
        environmentId={props.threadRef.environmentId}
        threadRef={props.threadRef}
        htmlRender={entry.htmlRender}
      />
    );
  }
  if (entry.kind === "mcp-app") {
    return (
      <McpAppFrame
        environmentId={props.threadRef.environmentId}
        threadId={entry.sourceThreadId}
        conversationThreadId={props.threadRef.threadId}
        itemId={entry.itemId}
        revision={entry.revision}
        app={entry.mcpApp}
        onSendMessage={props.onSendAppMessage}
      />
    );
  }
  return <StepMessage {...props} entry={entry} />;
}

function StepMessage({
  entry,
  threadRef,
  markdownCwd,
  skills,
  onImageExpand,
  onUseArtifactTemplate,
  allowance,
  onFullReply,
}: StepProps & {
  entry: Extract<StepEntry, { kind: "message" }>;
}) {
  const { message } = entry;
  const live = useAssistantMessageText(
    message.streaming ? threadRef : null,
    entry.projectedItem?.item.id,
  );
  const original = live ?? resolveUserMessagePresentation(message).text;
  const { text, clipped } =
    allowance === null
      ? { text: "", clipped: false }
      : message.role === "assistant"
        ? briefTutorText(original, allowance)
        : { text: original, clipped: false };
  return (
    <div
      className={
        message.role === "user"
          ? "ms-auto max-w-[90%] rounded-xl bg-message px-4 py-2 text-message-foreground"
          : "min-w-0"
      }
    >
      {message.attachments?.some(isImageAttachment) ? (
        <StepImages message={message} threadRef={threadRef} onImageExpand={onImageExpand} />
      ) : null}
      {text ? (
        <ChatMarkdown
          text={message.role === "assistant" ? readableArithmetic(text) : text}
          className="text-reading"
          cwd={markdownCwd}
          threadRef={threadRef}
          isStreaming={message.streaming}
          lineBreaks={shouldPreserveAssistantLineBreaks(text)}
          {...(skills && { skills })}
          onImageExpand={onImageExpand}
          onUseArtifactTemplate={onUseArtifactTemplate}
        />
      ) : null}
      {clipped && (
        <Button variant="ghost-muted" size="xs" onClick={onFullReply}>
          Full reply in History
        </Button>
      )}
    </div>
  );
}

function StepImages({
  message,
  threadRef,
  onImageExpand,
}: Pick<StepContentProps, "threadRef" | "onImageExpand"> & { message: ChatMessage }) {
  const resources = selectMessageImageResources(message.attachments);
  const urls = useAssetUrls(threadRef.environmentId, resources);
  const images = (message.attachments ?? []).filter(isImageAttachment).map((image) => {
    const url = urls[resources.findIndex((resource) => resource.attachmentId === image.id)];
    return url ? { ...image, previewUrl: url } : image;
  });
  return (
    <>
      {images.map((image) =>
        image.previewUrl ? (
          <button
            key={image.id}
            type="button"
            aria-label={`Preview ${image.name}`}
            className="block cursor-zoom-in"
            onClick={() => {
              const preview = buildExpandedImagePreview(images, image.id);
              if (preview) onImageExpand(preview);
            }}
          >
            <AttachmentImage
              name={image.name}
              mimeType={image.mimeType}
              src={image.previewUrl}
              alt={image.name}
              className="max-h-96 max-w-full rounded-lg"
            />
          </button>
        ) : null,
      )}
    </>
  );
}
