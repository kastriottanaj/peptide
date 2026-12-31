/**
 * Pricing rules carried over from the peptidebestellung.de checkout.
 *
 * IMPORTANT: these values exist here for DISPLAY only — showing the customer the
 * discount they have earned and how far they are from free shipping while they
 * are still in the cart. Medusa is authoritative for what is actually charged.
 *
 * The matching backend rules live in:
 *   - seed-commerce-rules.ts  (quantity tiers MENGE3…MENGE10)
 *   - seed-shipping.ts        (10 EUR inside Germany, VERSANDFREI100)
 *
 * Change a number here and you must change it there too, or the cart will
 * promise something the order does not honour. Note the free-shipping
 * threshold is measured on merchandise AFTER discount (`cart.item_total`),
 * which is what the promotion uses — not `item_subtotal`, and definitely not
 * `subtotal`, which includes shipping.
 *
 * See docs/specs/2026-07-26-checkout-workflow.md.
 */
import type { HttpTypes } from "@medusajs/types";

/** [minimum quantity of one line, discount rate] — highest threshold first. */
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

/**
 * Quantities the product page offers with one click. All but the first are the
 * start of a tier above, so that each can say what it saves.
 */
export const QUANTITY_OFFERS: readonly number[] = [1, 3, 5, 10];

/** The most of one pack size that can be asked for. */
export const MAX_QUANTITY = 99;

export const SHIPPING_FEE_EUR = 10;
export const FREE_SHIPPING_THRESHOLD_EUR = 100;

/**
 * Days a customer has to pay, counted from the order. The confirmation email
 * states the same, see `lib/order-email/render.ts` in the backend.
 */
export const PAYMENT_TERM_DAYS = 7;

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
 * What a line costs after the discount its quantity earns, to the cent what Medusa
 * charges. That needs the rounding: 5 × 29,90 € less 7 % is 139.035, but comes out
 * as 139.03499999999997 here and would be shown as one cent less.
 */
export function lineTotal(unitPrice: number, quantity: number): number {
	const total = unitPrice * quantity * (1 - quantityDiscountRate(quantity));
	return Number(total.toPrecision(12));
}

export function formatEur(amount: number, currency = "EUR"): string {
	return new Intl.NumberFormat("de-DE", {
		style: "currency",
		currency: currency.toUpperCase(),
	}).format(amount);
}

/** `3 %` */
export function formatPercent(rate: number): string {
	return new Intl.NumberFormat("de-DE", { style: "percent" }).format(rate);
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

export interface CartTotals {
	/** The goods before the discount. */
	subtotal: number;
	discount: number;
	/** The goods after the discount: what free shipping depends on. */
	goods: number;
	/** What is missing until shipping is free, 0 once it is. */
	untilFreeShipping: number;
	shipping: number;
	total: number;
}

/**
 * What the cart costs, shipping included.
 *
 * Medusa knows the shipping cost only once the checkout has set an option. Until
 * then this quotes the one rate there is, as the shop delivers to one country.
 */
export function cartTotals(
	cart: Pick<
		HttpTypes.StoreCart,
		"item_subtotal" | "item_total" | "shipping_methods" | "shipping_total" | "total"
	>,
): CartTotals {
	const subtotal = cart.item_subtotal ?? 0;
	const goods = cart.item_total ?? subtotal;
	const untilFreeShipping = Math.max(0, FREE_SHIPPING_THRESHOLD_EUR - goods);

	const rate = untilFreeShipping > 0 ? SHIPPING_FEE_EUR : 0;
	const { shipping, total } = cart.shipping_methods?.length
		? { shipping: cart.shipping_total ?? 0, total: cart.total ?? 0 }
		: { shipping: rate, total: goods + rate };

	return {
		subtotal,
		discount: goodsDiscount(subtotal, goods),
		goods,
		untilFreeShipping,
		shipping,
		total,
	};
}
