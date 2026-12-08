export class ApiError extends Error {
  constructor(
    message: string,
    public status: number | null,
  ) {
    super(message);
  }
}

/** IDs públicos de medição. Vazios = medição desligada (nenhum script nem aviso de cookies). */
const publicId = (value: unknown, pattern: RegExp) =>
  typeof value === "string" && pattern.test(value.trim()) ? value.trim() : null;
export const analyticsConfig = () => ({
  ga4MeasurementId: publicId(import.meta.env["VITE_GA4_MEASUREMENT_ID"], /^G-[A-Z0-9]{4,20}$/),
  metaPixelId: publicId(import.meta.env["VITE_META_PIXEL_ID"], /^[0-9]{6,20}$/),
});
