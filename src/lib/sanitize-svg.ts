// isomorphic-dompurify v4 exports the configured DOMPurify instance directly
// (the createDOMPurify factory was removed in v3 -> v4)
import DOMPurify from "isomorphic-dompurify";

export function sanitizeSvg(input: string | null | undefined): string | null {
  if (!input || typeof input !== "string") return null;
  const sanitize = (
    DOMPurify as unknown as {
      sanitize: (value: string, config: Record<string, unknown>) => string;
    }
  ).sanitize;
  return sanitize(input, {
    USE_PROFILES: { svg: true, svgFilters: true },
  });
}
