import type { HttpTypes } from "@medusajs/types";
import { snapshotCategories, snapshotProducts } from "./build-catalog";
import { medusa, getDefaultRegionId } from "./medusa";
import { withSortedSizes } from "./pack-size";
import { withThumbnail } from "./product-thumbnail";
import { isVariantAvailable } from "./variant-availability";

export { isVariantAvailable } from "./variant-availability";

/**
 * Catalog reads shared by the listing and the category pages, so the two cannot
 * drift in which fields they request or how they sort.
 */

const PRODUCT_FIELDS =
	"id,title,handle,description,thumbnail,metadata,updated_at,*images,*variants,+variants.inventory_quantity,*variants.options,*variants.calculated_price,*categories";

export type CatalogProduct = HttpTypes.StoreProduct;
export type CatalogCategory = HttpTypes.StoreProductCategory;

/** Products carrying a research_code are the real peptides; show them first. */
function isPeptide(product: CatalogProduct): boolean {
	return (
		typeof (product.metadata as Record<string, unknown> | null)
			?.research_code === "string"
	);
}

/**
 * Whether a variant can actually be ordered right now.
 *
 * `manage_inventory: false` means Medusa tracks no stock for it, so it is always
 * purchasable; anything else needs stock on hand or an explicit backorder
 * allowance. The current catalog has tracking off throughout, so today this
 * agrees with "the product has variants" — the point is that it stops agreeing
 * the moment real inventory is switched on, instead of hard-coding InStock into
 * the product JSON-LD and the "Verfügbar" badge for something unbuyable.
 */
export function isProductAvailable(product: CatalogProduct): boolean {
	return (product.variants ?? []).some(isVariantAvailable);
}

export function sortPeptidesFirst(products: CatalogProduct[]): CatalogProduct[] {
	return [...products].sort(
		(a, b) => Number(isPeptide(b)) - Number(isPeptide(a)),
	);
}

const prepare = (product: CatalogProduct): CatalogProduct =>
	withSortedSizes(withThumbnail(product));

export async function listProductsInSourceOrder(
	params: { categoryId?: string; limit?: number } = {},
): Promise<CatalogProduct[]> {
	const captured = await snapshotProducts(params);
	if (captured) return captured.map(prepare);

	const regionId = await getDefaultRegionId();
	const { products } = await medusa.store.product.list({
		region_id: regionId,
		fields: PRODUCT_FIELDS,
		limit: params.limit ?? 100,
		...(params.categoryId ? { category_id: [params.categoryId] } : {}),
	});
	return products.map(prepare);
}

export async function listProducts(
	params: { categoryId?: string; limit?: number } = {},
): Promise<CatalogProduct[]> {
	return sortPeptidesFirst(await listProductsInSourceOrder(params));
}

export async function listCategories(): Promise<CatalogCategory[]> {
	const captured = await snapshotCategories();
	const productCategories =
		captured ??
		(
			await medusa.store.category.list({
				fields: "id,name,handle,description",
				limit: 50,
			})
		).product_categories;
	return [...productCategories].sort((a, b) =>
		(a.name ?? "").localeCompare(b.name ?? "", "de"),
	);
}

/**
 * Free-text match over the fields a customer would plausibly search: product
 * name, research code and description. Done client-side over the already
 * fetched catalog because the store is small and static — no search service
 * needed at this size, and it keeps the page a single build-time fetch.
 */
export function filterProducts(
	products: CatalogProduct[],
	query: string,
): CatalogProduct[] {
	const needle = query.trim().toLowerCase();
	if (!needle) return products;

	return products.filter((product) => {
		const meta = (product.metadata ?? {}) as Record<string, unknown>;
		const haystack = [
			product.title,
			product.description,
			typeof meta.research_code === "string" ? meta.research_code : "",
			...(product.categories ?? []).map((c) => c.name),
		]
			.filter(Boolean)
			.join(" ")
			.toLowerCase();

		// Every whitespace-separated term must appear somewhere.
		return needle.split(/\s+/).every((term) => haystack.includes(term));
	});
}
