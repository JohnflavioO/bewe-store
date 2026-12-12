import { describe, expect, it } from "vitest";
import { isStaleChunkError } from "./chunkRecovery";

describe("isStaleChunkError", () => {
  it("reconhece arquivo de versão antiga do site", () => {
    expect(
      isStaleChunkError(new TypeError("Failed to fetch dynamically imported module: /assets/x.js")),
    ).toBe(true);
    expect(isStaleChunkError(new TypeError("Importing a module script failed."))).toBe(true);
  });
  it("não confunde com outros erros", () => {
    expect(isStaleChunkError(new Error("Cannot read properties of null"))).toBe(false);
    expect(isStaleChunkError(undefined)).toBe(false);
  });
});
