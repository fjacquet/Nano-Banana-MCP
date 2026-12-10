# Nano Banana 3 Support Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make `gemini-nano-banana-3` the default model and expose its transparent background, layered SVG and upscale features through the MCP server.

**Architecture:** Everything stays on `models.generateContent`. New request fields (`imageConfig.background`, `imageConfig.task`) are built in `buildGenerationConfig`, which also switches that one request to API version `v1alpha` (the default `v1beta` rejects them). Response handling decides per image whether to return it inline, and which file `continue_editing` may use, through a small pure helper so it can be unit-tested.

**Tech Stack:** TypeScript (ESM, NodeNext), `@google/genai` ^3, `@modelcontextprotocol/sdk`, Zod 4, Jest, Biome.

**Spec:** `docs/superpowers/specs/2026-12-10-nano-banana-3-design.md`

## Global Constraints

- Node minimum: `"node": ">=24.0.0"` in `package.json` `engines`.
- `@google/genai` dependency: `^3.9.0`.
- Model ID exactly `gemini-nano-banana-3` (no `-preview`). It becomes `DEFAULT_MODEL`; every existing model stays in `SUPPORTED_MODELS`.
- New request fields are sent upper-cased: `background` → `AUTO` / `TRANSPARENT` / `OPAQUE`; `task` → `SVG_LAYERING` / `UPSCALE`.
- `config.httpOptions = { apiVersion: "v1alpha" }` is present **iff** `background` or `task` is set.
- `.svg` must not enter `ALLOWED_IMAGE_EXTENSIONS` (input allow-list).
- Inline image budget: 20MB total per response (`MAX_IMAGE_SIZE_BYTES`).
- `upscale_image`: 1–4 `imagePaths`; with `imageSize: "8K"`, exactly 1.
- `"8K"` only on `upscale_image`; generate/edit sizes stay `512px`/`1K`/`2K`/`4K`.
- Never write to stdout except JSON-RPC.
- Release version `4.0.0`; both `version` fields in `server.json` match `package.json`.

## Review Focus

1. `upscale_image` with 2 paths and `imageSize: "8K"` → `InvalidParams` before any API call. Test: Task 6 integration check.
2. A response with only an SVG part (no PNG preview) → success text, file listed, `lastImagePath` becomes `null`, no `continue_editing` hint. Test: Task 4 `planOutputs` case + status-text check.
3. Two 15MB rasters in one response → first inline, second path-only (running total, not per image). Test: Task 4.
4. `continue_editing` called with `background`/`svg` → those options reach `editImage` (it spreads `args`). Test: Task 5 integration check on `edit_image`/`continue_editing` forwarding.
5. Plain requests (no new options) stay on the default API version (no `httpOptions`). Test: Task 2.

---

### Task 1: SDK 3 and Node 24 floor

**Files:**
- Modify: `package.json` (`@google/genai`, `engines.node`), `package-lock.json`
- Modify: `README.md:11` (badge `node->=24`), `README.md:103` ("Requires Node.js >= 24.0.0")
- Modify: `CLAUDE.md` ("Runtime: Node.js >= 24.0.0")

**Interfaces:** Produces: SDK 3.x types (`ImageConfig.background`, `ImageConfig.task`, `GenerateContentConfig.httpOptions`).

- [ ] **Step 1:** `npm install @google/genai@^3.9.0` and set `engines.node` to `>=24.0.0`.
- [ ] **Step 2:** Run `npm run typecheck && npm test && npm run build && npx tsx test-integration.ts`. Expected: all pass. If SDK 3 breaks `generateContent`, `candidates[].content.parts` or `groundingMetadata` typing, fix at the call sites in `src/index.ts` only.
- [ ] **Step 3:** Update README badge/text and CLAUDE.md runtime line.
- [ ] **Step 4:** Commit `chore(deps): @google/genai 3 and Node >= 24`.

### Task 2: `background`, `task` and `v1alpha` in `buildGenerationConfig`

**Files:**
- Modify: `src/generation-config.ts`
- Test: `src/test/generation-config.test.ts`

**Interfaces:**
- Produces: `export const VALID_BACKGROUNDS = ["auto", "transparent", "opaque"] as const;` `export type ImageTaskOpt = "svg_layering" | "upscale";` `GenerationOptions` gains `background?: string; task?: ImageTaskOpt;`. Return type gains `httpOptions?: { apiVersion: string }`.

- [ ] **Step 1: Failing tests**

```ts
test("sends background upper-cased in imageConfig, on v1alpha", () => {
  expect(buildGenerationConfig({ background: "transparent" })).toEqual({
    imageConfig: { background: "TRANSPARENT" },
    httpOptions: { apiVersion: "v1alpha" },
  });
});
test("sends task upper-cased, merged with imageSize", () => {
  expect(buildGenerationConfig({ task: "upscale", imageSize: "4K" })).toEqual({
    imageConfig: { imageSize: "4K", task: "UPSCALE" },
    httpOptions: { apiVersion: "v1alpha" },
  });
  expect(buildGenerationConfig({ task: "svg_layering" })).toEqual({
    imageConfig: { task: "SVG_LAYERING" },
    httpOptions: { apiVersion: "v1alpha" },
  });
});
test("plain options keep the default API version", () => {
  expect(buildGenerationConfig({ imageSize: "2K", thinkingLevel: "high" })).not.toHaveProperty("httpOptions");
});
```

- [ ] **Step 2:** `npm test -- generation-config` → FAIL.
- [ ] **Step 3:** Implement in `buildGenerationConfig`; keep the existing early `return undefined` when nothing is set. One-line comment: why `v1alpha` (v1beta rejects these fields, checked 2026-12-10).
- [ ] **Step 4:** `npm test -- generation-config` → PASS.
- [ ] **Step 5:** Commit `feat: background and image task options in generation config`.

### Task 3: Output-only SVG extension

**Files:**
- Modify: `src/image-mime.ts`
- Test: `src/test/image-mime.test.ts`

**Interfaces:** `extensionForMimeType("image/svg+xml") === ".svg"`; `ALLOWED_IMAGE_EXTENSIONS` and `mimeTypeForPath` unchanged. Produces `export function isVectorMimeType(mimeType?: string): boolean` (true only for `image/svg+xml`).

- [ ] **Step 1: Failing tests:** `extensionForMimeType("image/svg+xml")` → `".svg"`; `ALLOWED_IMAGE_EXTENSIONS` does not contain `".svg"`; `isVectorMimeType("image/svg+xml")` true, `isVectorMimeType("image/png")` false.
- [ ] **Step 2:** `npm test -- image-mime` → FAIL.
- [ ] **Step 3:** Add a separate `OUTPUT_ONLY_EXTENSIONS` map (`image/svg+xml → .svg`) consulted by `extensionForMimeType` after the main map.
- [ ] **Step 4:** `npm test -- image-mime` → PASS.
- [ ] **Step 5:** Commit `feat: save SVG output with .svg extension`.

### Task 4: Inline budget and `continue_editing` target

**Files:**
- Create: `src/output-plan.ts`
- Test: `src/test/output-plan.test.ts`
- Modify: `src/image-path.ts` (export `MAX_IMAGE_SIZE_BYTES`)
- Modify: `src/index.ts` `buildImageResponse` (~289–352)

**Interfaces:**
- Consumes: `isVectorMimeType` (Task 3), `MAX_IMAGE_SIZE_BYTES`.
- Produces:

```ts
export interface OutputImage { mimeType: string; sizeBytes: number }
export interface OutputDecision { inline: boolean; editable: boolean }
export function planOutputs(images: OutputImage[], maxBytes: number): OutputDecision[];
```

  Rules: vector → `inline: false, editable: false`. Raster → `editable = sizeBytes <= maxBytes`; `inline` = running inline total + size ≤ maxBytes (only inlined images count toward the total).
- `buildImageResponse(response, prefix: "generated" | "edited" | "upscaled", promptText: string, warnings: string[])`.

- [ ] **Step 1: Failing tests** (maxBytes = 20 * 1024 * 1024, MB = 1024 * 1024):
  - `[svg 1KB, png 1MB]` → `[{inline:false,editable:false},{inline:true,editable:true}]`
  - `[png 15MB, png 15MB]` → second `{inline:false, editable:true}`
  - `[png 76MB]` → `{inline:false, editable:false}`
  - `[]` → `[]`
- [ ] **Step 2:** `npm test -- output-plan` → FAIL.
- [ ] **Step 3:** Implement `planOutputs`.
- [ ] **Step 4:** `npm test -- output-plan` → PASS.
- [ ] **Step 5:** Wire into `buildImageResponse`: collect image parts first, call `planOutputs`, save every image, push an `image` block only when `inline`. Set `this.lastImagePath` to the last `editable` file, or `null` if none. Status text:
  - heading word from prefix ("generated" / "edited" / "upscaled"); omit the `Prompt:` line when `promptText` is empty;
  - files not inlined listed with "(not displayed: SVG)" or "(not displayed: too large)";
  - the `continue_editing` / `get_last_image_info` hints only when this response set `lastImagePath`; otherwise "Nothing from this response can be edited further with continue_editing."
  - "No image was generated" only when no image part at all.
- [ ] **Step 6:** `npm run typecheck && npm test && npm run lint` → pass.
- [ ] **Step 7:** Commit `feat: cap inline images per response and track editable output`.

### Task 5: Nano Banana 3 default and new options on generate/edit/continue

**Files:**
- Modify: `src/index.ts` (constants ~24–100, shapes ~103–158, `generateImage`, `editImage`)
- Modify: `test-integration.ts` (`requiredElements`, forwarding check)

**Interfaces:**
- Consumes: `VALID_BACKGROUNDS`, `GenerationOptions.background/task` (Task 2).
- Produces: `DEFAULT_MODEL = "gemini-nano-banana-3"`; `BackgroundOpt`, `SvgOpt` Zod options; `SvgOpt = z.boolean().optional()`, mapped as `task: svg ? "svg_layering" : undefined`.

- [ ] **Step 1: Failing integration checks:** add `"gemini-nano-banana-3"`, `"background"`, `"svg"`, `"upscale_image"` to `requiredElements`. Add a forwarding check modelled on `testGenerateForwardsOptions`: call `edit_image` with `model: "gemini-3.1-flash-lite-image", useGoogleSearch: true, background: "transparent"` on a non-existent path → expect the grounding error (proves the new field does not break schema parsing and options reach the handler before any API call).
- [ ] **Step 2:** `npm run build && npx tsx test-integration.ts` → new checks FAIL.
- [ ] **Step 3:** Add model to `SUPPORTED_MODELS`, set `DEFAULT_MODEL`, rewrite `MODEL_DESCRIPTION` (Nano Banana 3 default; 2.1 "previous default") and `ThinkingLevelOpt` description (Nano Banana 3: minimal/medium/high, default medium). Add `background: BackgroundOpt, svg: SvgOpt` to the three shapes. Descriptions: background — "transparent returns PNG; Nano Banana 3"; svg — "layered SVG plus PNG preview; Nano Banana 3; the SVG is saved, the preview can be edited further".
- [ ] **Step 4:** Forward `background` and `svg` in `generateImage` and `editImage` destructuring into `buildGenerationConfig`.
- [ ] **Step 5:** `npm run build && npx tsx test-integration.ts && npm test` → pass (except `upscale_image` element, done in Task 6).
- [ ] **Step 6:** Commit `feat: Nano Banana 3 default with background and svg options`.

### Task 6: `upscale_image` tool

**Files:**
- Modify: `src/index.ts` (new shape, `registerTool`, `upscaleImage` handler)
- Modify: `test-integration.ts`

**Interfaces:**
- Consumes: `buildGenerationConfig({ imageSize, task: "upscale" })`, `validateImagePath`, `mimeTypeForPath`, `buildImageResponse(response, "upscaled", "", warnings)`.
- Produces: tool `upscale_image` with shape `{ imagePaths: z.array(z.string()).min(1).max(4), imageSize: z.enum(["2K", "4K", "8K"]), model: ModelOpt }`.

- [ ] **Step 1: Failing integration check:** with fake key, call `upscale_image` with `imagePaths: ["/tmp/a.png", "/tmp/b.png"], imageSize: "8K"` → reply error text contains `8K`. Must not reach the network.
- [ ] **Step 2:** `npm run build && npx tsx test-integration.ts` → FAIL.
- [ ] **Step 3:** Implement `upscaleImage(args)`: configured check; `8K` with >1 path → `McpError(InvalidParams, "8K upscale takes one image at a time")`; `validateImagePath` each path (errors propagate); one `generateContent` with image parts only. If output image count ≠ input count, add a warning. Tool description mentions 8K takes ~35s and is saved by path only.
- [ ] **Step 4:** `npm run build && npx tsx test-integration.ts && npm test && npm run lint` → pass.
- [ ] **Step 5:** Commit `feat: upscale_image tool`.

### Task 7: Docs, changelog, version

**Files:** `README.md`, `docs/tools.md`, `docs/configuration.md`, `docs/index.md`, `CLAUDE.md` (model list, "6 MCP tools" → 7, new options), `CHANGELOG.md`, `package.json`, `server.json`.

- [ ] **Step 1:** Document `gemini-nano-banana-3` (default), `background`, `svg`, `upscale_image`, Node ≥ 24.
- [ ] **Step 2:** `npm version 4.0.0 --no-git-tag-version`; set both `server.json` versions to `4.0.0`; `CHANGELOG.md` 4.0.0 entry with a **Breaking** section (Node ≥ 24, default model).
- [ ] **Step 3:** `npm run docs:build && npx tsx test-integration.ts` → pass (version-match check included).
- [ ] **Step 4:** Commit `chore(release): 4.0.0`.

### Task 8: Live smoke test

- [ ] **Step 1:** `npm run build`, then with a throwaway stdio client script in the scratchpad (never print the key) call: `generate_image` with `background: "transparent"`; `generate_image` with `svg: true`; `upscale_image` on the transparent result at `"2K"`. Expected: PNG with alpha; `.svg` + PNG saved, only PNG inline; one 2K PNG; status texts match Task 4.
- [ ] **Step 2:** Run `upscale_image` with two images at `"2K"` once, to check the untested multi-image order/count. Record the result in the PR description.
