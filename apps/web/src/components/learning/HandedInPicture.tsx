import type { ChatImageAttachment, EnvironmentId } from "@aprende/contracts";

import { useAssetUrls } from "~/assets/assetUrls";
import { buildExpandedImagePreview, type ExpandedImagePreview } from "../chat/ExpandedImagePreview";
import { AttachmentImage } from "../media/AttachmentImage";

/**
 * The picture of a handed-in drawing or sketch, never a live canvas. It is drawn on white; dark
 * mode inverts it and screens it onto the card, where the inverted black ground adds nothing.
 */
export function HandedInPicture(props: {
  readonly picture: ChatImageAttachment;
  /** What the picture is, such as "Your drawing". */
  readonly name: string;
  readonly environmentId: EnvironmentId;
  readonly onImageExpand: ((preview: ExpandedImagePreview) => void) | undefined;
}) {
  const { picture, onImageExpand } = props;
  const [url] = useAssetUrls(props.environmentId, [
    { _tag: "attachment", attachmentId: picture.id },
  ]);
  if (!url) return null;
  const image = (
    <AttachmentImage
      name={picture.name}
      mimeType={picture.mimeType}
      src={url}
      alt={props.name}
      decoding="async"
      loading="lazy"
      className="block h-auto max-h-80 w-auto max-w-full dark:mix-blend-screen dark:hue-rotate-180 dark:invert"
    />
  );
  return onImageExpand === undefined ? (
    <div className="w-fit overflow-hidden rounded-lg border">{image}</div>
  ) : (
    <button
      type="button"
      className="w-fit cursor-zoom-in overflow-hidden rounded-lg border"
      aria-label={`Show ${props.name.toLowerCase()} larger`}
      onClick={() => {
        const preview = buildExpandedImagePreview([{ ...picture, previewUrl: url }], picture.id);
        if (preview) onImageExpand(preview);
      }}
    >
      {image}
    </button>
  );
}
