/**
 * Pricing rules carried over from the peptidebestellung.de checkout.
 *
 * IMPORTANT: these values exist here for DISPLAY only — showing the customer the
 * discount they have earned and how far they are from free shipping while they
 * are still in the cart. Medusa is authoritative for what is actually charged.
 *
 * The matching backend rules live in:
 *   - seed-commerce-rules.ts  (quantity tiers MENGE3…MENGE10)
 *   - seed-shipping.ts        (10/20 EUR zones, VERSANDFREI100)
 *
 * Change a number here and you must change it there too, or the cart will
 * promise something the order does not honour. Note the free-shipping
 * threshold is measured on merchandise AFTER discount (`cart.item_total`),
 * which is what the promotion uses — not `item_subtotal`, and definitely not
 * `subtotal`, which includes shipping.
 *
 * See docs/specs/2026-07-26-checkout-workflow.md.
 */

/** [minimum total quantity, discount rate] — highest threshold first. */
export const QUANTITY_DISCOUNT_TIERS: ReadonlyArray<readonly [number, number]> = [
	[10, 0.15],
	[9, 0.13],
	[8, 0.12],
	[7, 0.1],
	[6, 0.08],
	[5, 0.07],
	[4, 0.05],
	[3, 0.03],
];

export const SHIPPING_FEE_EUR = 10;
export const SHIPPING_FEE_OUTSIDE_GERMANY_EUR = 20;
export const FREE_SHIPPING_THRESHOLD_EUR = 100;

/**
 * Discount rate for the quantity of ONE cart line.
 *
 * The tiers are per line, not per cart. `seed-commerce-rules.ts` expresses them
 * as promotion `target_rules` on `items.quantity`, which select the individual
 * line items to discount — so a line of 3 gets 3 %, while three different
 * products at one unit each get nothing. Passing the cart's total unit count
 * here is what made the cart promise a discount the order did not honour.
 */
export function quantityDiscountRate(quantity: number): number {
	for (const [minimum, rate] of QUANTITY_DISCOUNT_TIERS) {
		if (quantity >= minimum) return rate;
	}
	return 0;
}

/**
 * The best rate any single line in the cart has earned.
 *
 * Each qualifying line is discounted at its own tier, so this is the headline
 * figure — "bis zu X %" — rather than a rate applied to the whole cart.
 */
export function bestLineDiscountRate(lineQuantities: readonly number[]): number {
	return lineQuantities.reduce(
		(best, quantity) => Math.max(best, quantityDiscountRate(quantity)),
		0,
	);
}

/**
 * The next tier reachable by adding units to a single existing line, or null
 * when some line is already at the top tier.
 *
 * `missing` counts units of the SAME position, because that is what moves a
 * line into the next tier. Counting them across the cart overstated progress.
 */
export function nextQuantityTier(
	lineQuantities: readonly number[],
): { quantity: number; rate: number; missing: number } | null {
	const ascending = [...QUANTITY_DISCOUNT_TIERS].sort((a, b) => a[0] - b[0]);
	// The line closest to a tier is the one with the most units; zero lines is
	// still a valid question ("what does the first tier need?").
	const bestLine = lineQuantities.reduce((best, quantity) => Math.max(best, quantity), 0);

	for (const [minimum, rate] of ascending) {
		if (bestLine < minimum) {
			return { quantity: minimum, rate, missing: minimum - bestLine };
		}
	}
	return null;
}

/** Shipping cost for a merchandise total that already has discounts applied. */
export function shippingTotal(
	merchandiseTotal: number,
	deliveryCountry = "de",
): number {
	if (merchandiseTotal <= 0) return 0;
	if (merchandiseTotal >= FREE_SHIPPING_THRESHOLD_EUR) return 0;

	const normalized = deliveryCountry.trim().toLowerCase();
	const isGermany = ["", "de", "deu", "deutschland", "germany"].includes(normalized);
	return isGermany ? SHIPPING_FEE_EUR : SHIPPING_FEE_OUTSIDE_GERMANY_EUR;
}

export function formatEur(amount: number, currency = "EUR"): string {
	return new Intl.NumberFormat("de-DE", {
		style: "currency",
		currency: currency.toUpperCase(),
	}).format(amount);
}

const CENTS = new Intl.NumberFormat("en-US", {
	maximumFractionDigits: 2,
	useGrouping: false,
});

/**
 * An amount in the cents `formatEur` shows.
 *
 * A percentage discount can leave half a cent, and `toFixed()` rounds some of
 * those the other way: 139.035 is shown as 139,04 but would become 139.03.
 */
export function asShown(amount: number): number {
	return Number(CENTS.format(amount));
}

/**
 * What was taken off the goods, for the discount row of a summary.
 *
 * Not Medusa's `discount_total`, which also counts waived shipping: from 100 €
 * on, that showed 10 € more than the customer had saved on the goods. Taken from
 * the shown amounts, so that the rows add up to the cent.
 */
export function goodsDiscount(subtotal: number, afterDiscount: number): number {
	return asShown(subtotal) - asShown(afterDiscount);
}
