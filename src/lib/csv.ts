const csvCell = (value: unknown) => {
  const text = value == null ? "" : String(value);
  // Evita que planilhas executem fórmulas vindas dos dados (=, +, -, @).
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return /[";\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** CSV com ponto e vírgula e vírgula decimal, como o Excel em português espera. */
export function toCsv(header: string[], rows: unknown[][]) {
  const num = (v: unknown) => (typeof v === "number" ? v.toFixed(2).replace(".", ",") : v);
  return "﻿" + [header, ...rows].map((r) => r.map((v) => csvCell(num(v))).join(";")).join("\r\n");
}
