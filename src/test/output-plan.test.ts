import { describe, expect, test } from "@jest/globals";
import { INLINE_BUDGET_BYTES, planOutputs } from "../output-plan.js";

const MB = 1024 * 1024;
const MAX = 20 * MB;
const limits = { inlineBudgetBytes: MAX, editableMaxBytes: MAX };

describe("planOutputs", () => {
  test("SVG is never inline or editable; its PNG preview is both", () => {
    expect(
      planOutputs(
        [
          { mimeType: "image/svg+xml", sizeBytes: 1024 },
          { mimeType: "image/png", sizeBytes: MB },
        ],
        limits,
      ),
    ).toEqual([
      { inline: false, editable: false },
      { inline: true, editable: true },
    ]);
  });

  test("inline budget is a running total across the response", () => {
    expect(
      planOutputs(
        [
          { mimeType: "image/png", sizeBytes: 15 * MB },
          { mimeType: "image/png", sizeBytes: 15 * MB },
        ],
        limits,
      ),
    ).toEqual([
      { inline: true, editable: true },
      { inline: false, editable: true },
    ]);
  });

  test("an image over the limit is neither inline nor editable", () => {
    expect(
      planOutputs([{ mimeType: "image/png", sizeBytes: 76 * MB }], limits),
    ).toEqual([{ inline: false, editable: false }]);
  });

  test("an image exactly at the limit is inline and editable", () => {
    expect(
      planOutputs([{ mimeType: "image/png", sizeBytes: MAX }], limits),
    ).toEqual([{ inline: true, editable: true }]);
  });

  test("no images, no decisions", () => {
    expect(planOutputs([], limits)).toEqual([]);
  });

  test("inline budget fits a 10MB stdio message once base64-encoded", () => {
    // MCP SDK stdio readers reject messages over 10MB (STDIO_DEFAULT_MAX_BUFFER_SIZE).
    expect(Math.ceil(INLINE_BUDGET_BYTES / 3) * 4).toBeLessThan(10 * MB);
  });

  test("two 2K upscales do not both go inline under the real budget", () => {
    expect(
      planOutputs(
        [
          { mimeType: "image/png", sizeBytes: 4.8 * MB },
          { mimeType: "image/png", sizeBytes: 4.6 * MB },
        ],
        { inlineBudgetBytes: INLINE_BUDGET_BYTES, editableMaxBytes: MAX },
      ),
    ).toEqual([
      { inline: true, editable: true },
      { inline: false, editable: true },
    ]);
  });
});
