import type { HttpTypes } from "@medusajs/types";

type Stock = Pick<
	HttpTypes.StoreProductVariant,
	"manage_inventory" | "allow_backorder" | "inventory_quantity"
>;

/** How many of a pack size can be ordered; unlimited where stock is not counted. */
export function unitsAvailable(variant: Stock): number {
	if (variant.manage_inventory === false || variant.allow_backorder) return Infinity;
	return Math.max(0, variant.inventory_quantity ?? 0);
}

/** Shared inventory rule for every storefront surface that exposes a variant. */
export function isVariantAvailable(variant: Stock): boolean {
	return unitsAvailable(variant) > 0;
}

/**
 * What a customer reads who asks for more of a pack size than is left. Without a
 * `name` the text refers to the size that is selected on the page.
 */
export function stockText(
	left: number,
	{ name, inCart = 0 }: { name?: string; inCart?: number } = {},
): string {
	if (left < 1) return `${name ?? "Diese Packgröße"} ist derzeit ausverkauft.`;

	const stock = `${name ? `Von ${name}` : "Davon"} ${left === 1 ? "ist" : "sind"} nur noch ${left} Stück auf Lager.`;
	if (inCart < 1) return stock;
	return `${stock} ${inCart} Stück ${inCart === 1 ? "liegt" : "liegen"} bereits in Ihrem Warenkorb.`;
}
