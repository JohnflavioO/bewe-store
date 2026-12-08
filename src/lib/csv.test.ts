import { describe, expect, it } from "vitest";
import { toCsv } from "./csv";

describe("toCsv", () => {
  it("usa ponto e vírgula, vírgula decimal e neutraliza fórmulas", () => {
    const csv = toCsv(
      ["Cliente", "Valor"],
      [
        ["=HYPERLINK(1)", 12.5],
        ['Ana "A"; B', 3],
      ],
    );
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toContain("'=HYPERLINK(1);12,50");
    expect(csv).toContain('"Ana ""A""; B";3,00');
  });
});
