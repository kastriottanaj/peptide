import type { HttpTypes } from "@medusajs/types";

type Sized = {
	variants: Pick<HttpTypes.StoreProductVariant, "title">[] | null;
};

const IN_MILLIGRAMS: Record<string, number> = { g: 1000, mcg: 0.001, "\u03bcg": 0.001 };

/** `2,5 mg` is 2.5 and `500 µg` is 0.5. A title without an amount sorts last. */
function amount(title: string | null): number {
	const match = /^\s*(\d+(?:[.,]\d+)?)\s*(\p{L}*)/u.exec(title ?? "");
	if (!match) return Number.POSITIVE_INFINITY;
	// Two characters look like µ. NFKC turns both into U+03BC.
	const unit = match[2].normalize("NFKC").toLowerCase();
	return Number(match[1].replace(",", ".")) * (IN_MILLIGRAMS[unit] ?? 1);
}

/** Pack sizes from small to large. Medusa returns them in no useful order. */
export function withSortedSizes<T extends Sized>(product: T): T {
	if (!product.variants) return product;
	return {
		...product,
		variants: [...product.variants].sort((a, b) => amount(a.title) - amount(b.title)),
	};
}
