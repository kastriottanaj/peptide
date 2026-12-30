import type { HttpTypes } from "@medusajs/types";

type Pictured = {
	thumbnail: string | null;
	images: Pick<HttpTypes.StoreProductImage, "url" | "rank">[] | null;
};

/**
 * Pictures added to an existing product leave `thumbnail` empty until someone
 * picks one in the admin. Every page shows `thumbnail`, so fall back to the
 * first picture rather than showing none.
 */
export function withThumbnail<T extends Pictured>(product: T): T {
	if (product.thumbnail) return product;
	const [first] = [...(product.images ?? [])].sort((a, b) => a.rank - b.rank);
	return { ...product, thumbnail: first?.url ?? null };
}
