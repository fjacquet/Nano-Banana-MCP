import path from "node:path";

// Single mapping used both to name saved images and to label images read back.
const EXTENSION_TO_MIME_TYPE: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

// Formats Gemini can return but that are never accepted as input images.
const OUTPUT_ONLY_EXTENSIONS: Record<string, string> = {
  ".svg": "image/svg+xml",
};

export function mimeTypeForPath(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return EXTENSION_TO_MIME_TYPE[ext] || "image/jpeg";
}

export function extensionForMimeType(mimeType?: string): string {
  const match = Object.entries({
    ...EXTENSION_TO_MIME_TYPE,
    ...OUTPUT_ONLY_EXTENSIONS,
  }).find(([, type]) => type === mimeType);
  return match ? match[0] : ".png";
}

export function isVectorMimeType(mimeType?: string): boolean {
  return mimeType === "image/svg+xml";
}

export const ALLOWED_IMAGE_EXTENSIONS = Object.keys(EXTENSION_TO_MIME_TYPE);
