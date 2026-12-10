export const PRESET_ASPECT_RATIOS = {
  web: "16:9",
  phone: "9:16",
  webconf: "16:9",
  banner: "4:1",
  square: "1:1",
} as const;

export const VALID_PRESETS = [
  "web",
  "phone",
  "webconf",
  "banner",
  "square",
] as const;

export type Preset = (typeof VALID_PRESETS)[number];

export const VALID_BACKGROUNDS = ["auto", "transparent", "opaque"] as const;

export type ImageTaskOpt = "svg_layering" | "upscale";

export interface GenerationOptions {
  preset?: Preset;
  aspectRatio?: string;
  imageSize?: string;
  useGoogleSearch?: boolean;
  thinkingLevel?: string;
  background?: string;
  task?: ImageTaskOpt;
}

export function buildGenerationConfig({
  preset,
  aspectRatio: explicitAspectRatio,
  imageSize,
  useGoogleSearch,
  thinkingLevel,
  background,
  task,
}: GenerationOptions):
  | {
      imageConfig?: object;
      tools?: object[];
      thinkingConfig?: object;
      httpOptions?: { apiVersion: string };
    }
  | undefined {
  // An explicit aspectRatio wins over the preset.
  const aspectRatio =
    explicitAspectRatio ?? (preset && PRESET_ASPECT_RATIOS[preset]);
  const imageConfig =
    aspectRatio || imageSize || background || task
      ? {
          ...(aspectRatio && { aspectRatio }),
          ...(imageSize && { imageSize }),
          ...(background && { background: background.toUpperCase() }),
          ...(task && { task: task.toUpperCase() }),
        }
      : undefined;
  const tools = useGoogleSearch ? [{ googleSearch: {} }] : undefined;
  // Tool inputs use Google's documented lower-case names; the SDK's ThinkingLevel enum is upper-case.
  const thinkingConfig = thinkingLevel
    ? { thinkingLevel: thinkingLevel.toUpperCase() }
    : undefined;
  // The default API version (v1beta) rejects background and task: "Unknown name" (checked 2026-12-10).
  const httpOptions =
    background || task ? { apiVersion: "v1alpha" } : undefined;
  if (!imageConfig && !tools && !thinkingConfig) return undefined;
  return {
    ...(imageConfig && { imageConfig }),
    ...(tools && { tools }),
    ...(thinkingConfig && { thinkingConfig }),
    ...(httpOptions && { httpOptions }),
  };
}
