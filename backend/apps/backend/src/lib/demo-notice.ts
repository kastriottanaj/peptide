/**
 * The sentence `seed-peptides.ts` adds to the description of every demo product.
 * It tells a reader that the analysis data and the prices on it are invented.
 *
 * It has to leave together with the `demo` flag. While it stands in the
 * description, the product page, the structured data and the sitemap caption
 * all call the product a demo, whatever the flag says.
 */
export const DEMO_NOTICE =
  "Demo-Produkt. Reinheit, COA-Status und Preise sind Platzhalter und müssen vor einer Veröffentlichung durch echte, laborgeprüfte Analysedaten ersetzt werden.";

/** The description without the notice. Any other text comes back unchanged. */
export function withoutDemoNotice(description: string | null): string | null {
  if (!description?.includes(DEMO_NOTICE)) {
    return description;
  }

  return description
    .split(DEMO_NOTICE)
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" ");
}
