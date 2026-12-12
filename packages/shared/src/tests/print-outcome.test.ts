import { expect, it } from "vitest";
import { printOutcome } from "../print-outcome.js";

it("distinguishes paper output from simulation, partial failure and unconfirmed delivery", () => {
  const done = { printed: 1, failed: 0 };
  expect(printOutcome("KOT saved.", done, "live")).toEqual({ needsReview: false, text: "KOT saved. Sent to the printer." });
  expect(printOutcome("KOT saved.", done, "test").text).toContain("Nothing printed");
  expect(printOutcome("KOT saved.", { printed: 1, failed: 2 }, "live").text).toContain("1 sent, 2 failed");
  expect(printOutcome("KOT saved.", { ...done, skipped: 1 }, "live").needsReview).toBe(true);
  expect(printOutcome("KOT saved.", undefined, "live").needsReview).toBe(true);
});
