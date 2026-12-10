import { isVectorMimeType } from "./image-mime.js";

// MCP SDK stdio readers reject a message over 10MB (STDIO_DEFAULT_MAX_BUFFER_SIZE),
// and base64 grows images by 4/3: 7MB of images leaves room for the JSON and text.
export const INLINE_BUDGET_BYTES = 7 * 1024 * 1024;

export interface OutputImage {
  mimeType: string;
  sizeBytes: number;
}

export interface OutputDecision {
  inline: boolean; // returned to the client as an image block
  editable: boolean; // continue_editing can read it back
}

export interface OutputLimits {
  inlineBudgetBytes: number; // total for the whole response
  editableMaxBytes: number; // continue_editing input limit
}

export function planOutputs(
  images: OutputImage[],
  { inlineBudgetBytes, editableMaxBytes }: OutputLimits,
): OutputDecision[] {
  let inlineTotal = 0;
  return images.map(({ mimeType, sizeBytes }) => {
    if (isVectorMimeType(mimeType)) return { inline: false, editable: false };
    const inline = inlineTotal + sizeBytes <= inlineBudgetBytes;
    if (inline) inlineTotal += sizeBytes;
    return { inline, editable: sizeBytes <= editableMaxBytes };
  });
}
