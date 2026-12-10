import { describe, expect, test } from "@jest/globals";
import { planOutputs } from "../output-plan.js";

const MB = 1024 * 1024;
const MAX = 20 * MB;

describe("planOutputs", () => {
  test("SVG is never inline or editable; its PNG preview is both", () => {
    expect(
      planOutputs(
        [
          { mimeType: "image/svg+xml", sizeBytes: 1024 },
          { mimeType: "image/png", sizeBytes: MB },
        ],
        MAX,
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
        MAX,
      ),
    ).toEqual([
      { inline: true, editable: true },
      { inline: false, editable: true },
    ]);
  });

  test("an image over the limit is neither inline nor editable", () => {
    expect(
      planOutputs([{ mimeType: "image/png", sizeBytes: 76 * MB }], MAX),
    ).toEqual([{ inline: false, editable: false }]);
  });

  test("an image exactly at the limit is inline and editable", () => {
    expect(
      planOutputs([{ mimeType: "image/png", sizeBytes: MAX }], MAX),
    ).toEqual([{ inline: true, editable: true }]);
  });

  test("no images, no decisions", () => {
    expect(planOutputs([], MAX)).toEqual([]);
  });
});
