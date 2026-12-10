# Tools Reference

## generate_image

Create a new image from a text prompt.

```typescript
generate_image({
  prompt: "A futuristic city at night with neon lights",
  model?: "gemini-nano-banana-3", // optional, default
  aspectRatio?: "16:9",
  imageSize?: "2K",
  thinkingLevel?: "high"
})
```

| Parameter | Required | Description |
|-----------|----------|-------------|
| `prompt` | Yes | Text description of the image to create |
| `model` | No | Model to use, see [Image options](#image-options) |
| `preset` | No | Shape by use (`web`, `phone`, `webconf`, `banner`, `square`), see [Image options](#image-options) |
| `aspectRatio` | No | Output shape, see [Image options](#image-options) |
| `imageSize` | No | Output resolution, see [Image options](#image-options) |
| `useGoogleSearch` | No | Google Search grounding (not on Lite), see [Image options](#image-options) |
| `thinkingLevel` | No | Reasoning effort, see [Image options](#image-options) |
| `background` | No | `transparent` / `opaque` / `auto`, see [Image options](#image-options) |
| `svg` | No | Layered SVG plus PNG preview, see [Image options](#image-options) |

## edit_image

Edit a specific image file, optionally using reference images.

```typescript
edit_image({
  imagePath: "/path/to/image.png",
  prompt: "Add a rainbow in the sky",
  referenceImages?: ["/path/to/reference.jpg"],
  model?: "gemini-2.5-flash-image"
})
```

| Parameter | Required | Description |
|-----------|----------|-------------|
| `imagePath` | Yes | Full file path to the image to edit |
| `prompt` | Yes | Text describing the modifications |
| `referenceImages` | No | Array of file paths for style transfer / guidance |
| `model` | No | Model to use, see [Image options](#image-options) |
| `preset` | No | Shape by use (`web`, `phone`, `webconf`, `banner`, `square`), see [Image options](#image-options) |
| `aspectRatio` | No | Output shape, see [Image options](#image-options) |
| `imageSize` | No | Output resolution, see [Image options](#image-options) |
| `useGoogleSearch` | No | Google Search grounding (not on Lite), see [Image options](#image-options) |
| `thinkingLevel` | No | Reasoning effort, see [Image options](#image-options) |
| `background` | No | `transparent` / `opaque` / `auto`, see [Image options](#image-options) |
| `svg` | No | Layered SVG plus PNG preview, see [Image options](#image-options) |

## continue_editing

Continue editing the last generated/edited image in the session.

```typescript
continue_editing({
  prompt: "Make it more colorful",
  referenceImages?: ["/path/to/style.jpg"],
  model?: "gemini-2.5-flash-image"
})
```

| Parameter | Required | Description |
|-----------|----------|-------------|
| `prompt` | Yes | Text describing the modifications |
| `referenceImages` | No | Array of reference image file paths |
| `model` | No | Model to use, see [Image options](#image-options) |
| `preset` | No | Shape by use (`web`, `phone`, `webconf`, `banner`, `square`), see [Image options](#image-options) |
| `aspectRatio` | No | Output shape, see [Image options](#image-options) |
| `imageSize` | No | Output resolution, see [Image options](#image-options) |
| `useGoogleSearch` | No | Google Search grounding (not on Lite), see [Image options](#image-options) |
| `thinkingLevel` | No | Reasoning effort, see [Image options](#image-options) |
| `background` | No | `transparent` / `opaque` / `auto`, see [Image options](#image-options) |
| `svg` | No | Layered SVG plus PNG preview, see [Image options](#image-options) |

## Image options

Shared by `generate_image`, `edit_image` and `continue_editing`. All are optional; when one is omitted the server sends nothing for it and the model's own default applies. Not every model supports every value: Google's API rejects an unsupported combination with an explicit error, which the tool returns as-is.

| Option | Values | Notes |
|--------|--------|-------|
| `model` | `gemini-nano-banana-3` (default), `gemini-nano-banana-2.1`, `gemini-3-pro-image`, `gemini-3.1-flash-image`, `gemini-3.1-flash-lite-image`, `gemini-2.5-flash-image` | See [Model Selection](./configuration.md#model-selection). |
| `preset` | `web`, `phone`, `webconf`, `banner`, `square` | Shape by use: `web` = 16:9 landscape, `phone` = 9:16 portrait, `webconf` = 16:9 video-call background (Zoom, Teams), `banner` = 4:1 wide strip (LinkedIn banner is 1584×396, also 4:1), `square` = 1:1. An explicit `aspectRatio` wins when both are given. Size is `imageSize`. |
| `aspectRatio` | `1:1`, `2:3`, `3:2`, `3:4`, `4:3`, `4:5`, `5:4`, `9:16`, `16:9`, `21:9`, and the panoramic `1:4`, `4:1`, `1:8`, `8:1` | Omitted, the model picks the shape: in testing every model returned landscape output for new images (about 16:9, e.g. 1376×768), while edits kept the source image's shape. Pass `"1:1"` explicitly for a square image. |
| `imageSize` | `512px`, `1K`, `2K`, `4K` | Model default is `1K`. `512px` works only on `gemini-3.1-flash-image`; Nano Banana 2.1 rejects it. Nano Banana 2 Lite produces `1K` only. `8K` exists only on [upscale_image](#upscale-image). |
| `useGoogleSearch` | `true` / `false` | Grounds the image in live Google Search results (current dates, weather, events). Works on every model except `gemini-3.1-flash-lite-image`, which is rejected before the API is called (Google refuses it too). |
| `thinkingLevel` | `minimal`, `medium`, `high` | How much the model reasons before drawing. `high` helps complex prompts (infographics, text in images, several consistent characters) but is slower; `minimal` is fastest and cheapest. Model default is `medium` on Nano Banana 3 and 2.1. `gemini-3.1-flash-image` and Lite accept only `minimal` / `high`; `gemini-2.5-flash-image` has no thinking levels. |
| `background` | `auto`, `transparent`, `opaque` | Nano Banana 3. `transparent` returns a PNG with an alpha channel (logos, stickers, cut-outs). |
| `svg` | `true` / `false` | Nano Banana 3. Returns a layered SVG (one named group per element, e.g. `layer-banana`, `layer-typography`) plus a PNG preview. In testing (Dec 2026) a new logo came back as pure vector shapes (1 KB), while edits of a photo kept one embedded bitmap inside the layers (about 2 MB): layers are separated, but not always editable paths. The SVG is saved and listed by path; the PNG preview is shown and becomes the image `continue_editing` works on. |

**Large and vector output.** A response shows at most 7 MB of images in total (MCP clients reject messages over 10 MB, and images grow by a third when encoded); anything beyond that is saved and listed by path with "not displayed: too large". SVG files are always listed by path ("not displayed: SVG").

**Output format.** You cannot choose it directly: the Gemini API does not accept an output format for these models. `background: "transparent"` returns PNG, and `svg: true` returns SVG plus a PNG preview. In testing (Nov 2026) `gemini-nano-banana-2.1`, `gemini-3.1-flash-image`, `gemini-3.1-flash-lite-image` and `gemini-3-pro-image` all returned JPEG whatever the aspect ratio, size or grounding, and only the legacy `gemini-2.5-flash-image` returned PNG. Saved files get the matching extension (`.jpg` or `.png`).

## upscale_image

Upscale existing images to 2K, 4K or 8K without changing their content. Nano Banana 3 only.

```typescript
upscale_image({
  imagePaths: ["/path/to/image.png"],
  imageSize: "4K",
  model?: "gemini-nano-banana-3" // optional, default
})
```

| Parameter | Required | Description |
|-----------|----------|-------------|
| `imagePaths` | Yes | 1 to 4 image files; only 1 with `8K`. One output per input, in order |
| `imageSize` | Yes | `2K`, `4K` or `8K` |
| `model` | No | Model to use, see [Image options](#image-options) |

`8K` takes about 35 seconds and needs an input of about 2K or more. In testing a 2K → 8K PNG was 76 MB: such files are saved and returned by path only, and cannot be edited further with `continue_editing`.

## get_last_image_info

Get information about the last generated/edited image.

```typescript
get_last_image_info()
```

No parameters.

## configure_gemini_token

Configure your Gemini API key (saved to `~/.nano-banana-config.json`).

```typescript
configure_gemini_token({
  apiKey: "your-gemini-api-key"
})
```

| Parameter | Required | Description |
|-----------|----------|-------------|
| `apiKey` | Yes | Gemini API key from Google AI Studio |

## get_configuration_status

Check if the API key is configured and its source.

```typescript
get_configuration_status()
```

No parameters.
