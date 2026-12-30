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
import { readableArithmetic } from "./lesson.logic";

type TimelineProps = ComponentProps<typeof MessagesTimeline>;
export interface StepContentProps {
  readonly threadRef: ScopedThreadRef;
  readonly markdownCwd: TimelineProps["markdownCwd"];
  readonly onImageExpand: TimelineProps["onImageExpand"];
  readonly onSendAppMessage: TimelineProps["onSendAppMessage"];
  readonly onUseArtifactTemplate: TimelineProps["onUseArtifactTemplate"];
  readonly skills: TimelineProps["skills"];
}

export function LessonStepContent({ entry, ...props }: StepContentProps & { entry: StepEntry }) {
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
}: StepContentProps & {
  entry: Extract<StepEntry, { kind: "message" }>;
}) {
  const { message } = entry;
  const live = useAssistantMessageText(
    message.streaming ? threadRef : null,
    entry.projectedItem?.item.id,
  );
  const text = live ?? resolveUserMessagePresentation(message).text;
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
