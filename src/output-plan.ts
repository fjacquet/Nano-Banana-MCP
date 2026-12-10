import { isVectorMimeType } from "./image-mime.js";

export interface OutputImage {
  mimeType: string;
  sizeBytes: number;
}

export interface OutputDecision {
  inline: boolean; // returned to the client as an image block
  editable: boolean; // continue_editing can read it back
}

// The inline budget is for the whole response: several large images must not
// add up to a JSON-RPC message the client cannot handle.
export function planOutputs(
  images: OutputImage[],
  maxBytes: number,
): OutputDecision[] {
  let inlineTotal = 0;
  return images.map(({ mimeType, sizeBytes }) => {
    if (isVectorMimeType(mimeType)) return { inline: false, editable: false };
    const inline = inlineTotal + sizeBytes <= maxBytes;
    if (inline) inlineTotal += sizeBytes;
    return { inline, editable: sizeBytes <= maxBytes };
  });
}
