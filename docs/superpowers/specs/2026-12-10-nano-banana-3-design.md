# Nano Banana 3 support — design

Date: 2026-12-10. Branch: `feat/nano-banana-3`.

## Intent

Google released Nano Banana 3 (blog post 2026-12-08, Google Cloud dev guide 2026-12-09). The MCP server should offer it as the default model and expose its new capabilities: transparent backgrounds, SVG layered output, and upscaling. MCP server only; a standalone CLI was discussed and dropped.

## Goals

- `gemini-nano-banana-3` supported and made `DEFAULT_MODEL`.
- `background` option (transparent / opaque / auto) on `generate_image`, `edit_image`, `continue_editing`.
- SVG layered output as an option on the same three tools.
- New tool `upscale_image`: upscale one or more existing images to a larger size.
- All on the existing `models.generateContent` path.

## Non-goals

- CLI.
- Interactions API, GCS / URI delivery, masks (`reference_type="mask"`), custom `WxH` sizes, `thinking_summaries`, `image_search` grounding type.
- Retiring older models. Google announced no deprecation; all current models stay.

## Anti-goals

- SVG markup dumped into the "Description" text or returned as an MCP image block clients cannot render.
- `.svg` accepted as an *input* to edit tools as a side effect of saving SVG output.
- A response so large (8K inline base64) that it breaks the stdio JSON-RPC channel.
- Per-model capability tables in code. Same policy as `thinkingLevel`: Google rejects unsupported combinations and the error is passed through.

## Constraints and findings

- `@google/genai` must move from `^2.8.0` to `^3` (3.9.0 checked). Installed 2.32 `ImageConfig` has no `background`/`task`.
- SDK 3.9 `GenerateContentConfig.imageConfig: ImageConfig` has `background?: Background` (`AUTO`/`TRANSPARENT`/`OPAQUE`) and `task?: ImageTask` (`UPSCALE`/`SVG_LAYERING`). The mldev (Gemini API) converter passes both through (`index.mjs` ~6957, ~24647).
- SDK model union lists `"gemini-nano-banana-3"`: no `-preview` suffix.
- `ImageTask.UPSCALE`: "Upscales the input images to `image_size` without changing their content. Returns one image per input image, in input order."
- `Background.TRANSPARENT` requires PNG output (fails with `INVALID_ARGUMENT` on JPEG).
- Dev guide: 8K upscale needs ~2K+ input; its example delivers to GCS, not inline.
- stdout is JSON-RPC; never log there.
- `@google/genai@3.9.0` requires Node `>=22` (2.32 already required `>=20`; `package.json` still says `>=18`).
- **Node minimum: 24 (user decision).** `engines.node` becomes `>=24.0.0`; README, docs and CLAUDE.md ("Runtime") updated. CI already runs Node 24.

## Approaches considered

- **A. Options on existing tools + dedicated `upscale_image` tool (chosen by user).** `background` and SVG fit the generate/edit verbs. Upscale has no prompt and returns one image per input, so it is its own tool; Claude picks it reliably.
- **B. Everything as options, upscale as a `task` on `edit_image`.** No new tool, but `edit_image` would gain a mode where its required prompt is ignored. Rejected: easy to misuse.
- **Interactions API second code path.** Initially assumed necessary; dropped after finding SDK 3.9 exposes `background`/`task` on `generateContent`.

## Design

### Probe results (2026-12-10, SDK 3.9.0, `gemini-nano-banana-3`, run with the user's approval)

| Probe | Result |
|---|---|
| `background`/`task` on default API version (`v1beta`) | **400** `Unknown name "background" at 'generation_config.image_config'` (same for `task`) |
| Same on `v1alpha` (client-level or per-request `config.httpOptions.apiVersion`) | OK |
| Plain request, no new fields, `v1beta` | OK, `image/jpeg` |
| `background: TRANSPARENT`, 1K | 1 part, `image/png`, 1344x756, RGBA (colour type 6) |
| `task: SVG_LAYERING`, 1K | 4 parts: `toolCall` + `toolResponse` (`toolType: MEDIA_PROCESSING`, no text/inlineData), then `inlineData image/svg+xml` (real vector, named `<g id="layer-...">` groups, 1KB–2.3MB), then `inlineData image/png` preview |
| `task: UPSCALE` to 2K, image only, **no text part** | 1 part, `image/png`, 2688x1512, alpha kept, 4.8MB |
| `task: UPSCALE` to 8K from that 2K | inline accepted, 34s, **76MB PNG** |

Consequences:
- New fields need `v1alpha`. Send `config.httpOptions = { apiVersion: "v1alpha" }` **only when** `background` or `task` is set, so every existing request stays on the default version.
- SVG arrives as `inlineData`, never text. The extra `toolCall`/`toolResponse` parts are already ignored by `buildImageResponse` (no `text`, no `inlineData`).
- Upscale needs no prompt.
- 8K works but cannot be sent back inline over MCP.

### Model

- Add `"gemini-nano-banana-3"` to `SUPPORTED_MODELS`, set `DEFAULT_MODEL` to it. `gemini-nano-banana-2.1` stays, described as previous default.
- Update `MODEL_DESCRIPTION`, the `ThinkingLevelOpt` description (Nano Banana 3 accepts minimal/medium/high, default medium), and the CLAUDE.md "Adding or Renaming a Model" checklist files: `test-integration.ts` `requiredElements`, `README.md`, `docs/tools.md`, `docs/configuration.md`, `docs/index.md`, `CLAUDE.md` model list.

### `background` option

- `BackgroundOpt = z.enum(["auto", "transparent", "opaque"]).optional()` on generate / edit / continue shapes.
- `buildGenerationConfig` gains `background`, sent upper-cased inside `imageConfig` (same pattern as `thinkingLevel`), and adds `httpOptions: { apiVersion: "v1alpha" }` when `background` or `task` is present.
- Description says transparent output is PNG, best supported on Nano Banana 3.

### SVG option

- `svg: z.boolean().optional()` on generate / edit / continue, described as "return the image as layered SVG (Nano Banana 3)".
- `buildGenerationConfig` gains `task`; `svg: true` maps to `imageConfig.task = "SVG_LAYERING"`.
- Saving: an **output-only** MIME map entry `image/svg+xml → .svg` in `image-mime.ts`, separate from `EXTENSION_TO_MIME_TYPE`, so `ALLOWED_IMAGE_EXTENSIONS` (input allow-list) is unchanged.
- Response: the SVG part is saved and listed under "Image saved to", but **not** pushed as an MCP `image` content block. The PNG preview part is handled like any image (saved, returned inline, becomes `lastImagePath`), so `continue_editing` works on the preview.

### `upscale_image` tool

- Input: `imagePaths: string[]` (min 1), `imageSize` (required; `"2K"`, `"4K"`, `"8K"`), `model` (optional, defaults to `DEFAULT_MODEL`).
- Each path goes through `validateImagePath`. Unlike `edit_image` reference images, a bad path is an error, not a warning: the user asked for that exact image.
- Request: image parts only, `config.imageConfig = { imageSize, task: "UPSCALE" }` (+ `v1alpha` via `buildGenerationConfig`).
- One request for all inputs. Google documents "one image per input image, in input order" (SDK `ImageTask.UPSCALE`); only single-image was probed. If the output count differs from the input count, the response adds a warning and does not claim an input→output mapping. *(builder-check call)*
- Limits *(builder-check call)*: at most 4 `imagePaths`; with `"8K"`, exactly 1 (an 8K upscale took ~35s; several would risk client timeouts). Enforced in the Zod schema / handler with a clear `InvalidParams` error.
- A bad path is an error, not a warning (see above).
- Response via existing `buildImageResponse` with prefix `"upscaled"`. Status text says "upscaled", not "generated"/"edited".

### 8K and large outputs

- `"8K"` is offered only on `upscale_image`. `VALID_IMAGE_SIZES` for generate/edit stays `512px`/`1K`/`2K`/`4K`.
- `buildImageResponse` keeps a **running total** of inline image bytes per response, capped at the existing 20MB (`MAX_IMAGE_SIZE_BYTES` in `image-path.ts`, exported). Images that would push past the cap are saved and listed by path only, with a note that they were too large to display. *(builder-check call: the anti-goal is the whole message, not one image)*

### `lastImagePath` rules *(builder-check call)*

- Set to the last saved **raster** file (not SVG) whose size is ≤ 20MB, i.e. one `continue_editing` can read back.
- If a response produced no such file (8K-only output, SVG without preview, text only), set it to `null`, so `continue_editing` fails with its existing "generate a new image first" error instead of silently editing an older image. Status text says why.
- An SVG-only response counts as success ("Image saved to" lists it); the `continue_editing` hint is shown only when `lastImagePath` was set by this response.
- 8K upscale takes ~35s; tool description says so.

### Tests

- `src/test/generation-config.test.ts`: `background` and `svg` mapping (upper-casing, merge with aspectRatio/imageSize, absent → no `imageConfig`).
- `src/test/generation-config.test.ts`: `httpOptions.apiVersion = "v1alpha"` present iff `background` or `task` set.
- `src/test/image-mime.test.ts`: `image/svg+xml → .svg`; `.svg` not in `ALLOWED_IMAGE_EXTENSIONS`.
- `test-integration.ts`: new model in `requiredElements`; extend the pass-through guard so `background` and `svg` reach `buildGenerationConfig` from all three handlers; `upscale_image` registered.

### Release

- `CHANGELOG.md` entry. Version **4.0.0** *(my call: raising the Node floor to 24 and changing the default model are breaking for pinned users)*. Release steps per CLAUDE.md, including both `server.json` versions.

## Left to the builder

- Where SVG-response logic lives (inside `buildImageResponse` or a small helper).
- Exact wording of tool descriptions.
- Whether `upscale_image` maps `imageSize` + task through `buildGenerationConfig` (preferred) or builds its config inline.
- Handling of SDK 3.x breaking changes, if any touch `generateContent`, `candidates[].content.parts`, or `groundingMetadata`.
