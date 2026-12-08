import { describe, expect, it } from "vitest";
import { sumByProduct } from "./quoteItems";

describe("sumByProduct", () => {
  it("soma as cores do mesmo produto e ordena por id", () => {
    expect(
      sumByProduct([
        { id: "b", qty: 1 },
        { id: "a", qty: 2 },
        { id: "b", qty: 3 },
      ]),
    ).toEqual([
      { id: "a", qty: 2 },
      { id: "b", qty: 4 },
    ]);
  });
});
