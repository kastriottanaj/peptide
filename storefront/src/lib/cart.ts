/**
 * Browser-side cart. The storefront builds to static HTML, so the cart lives
 * entirely in the client: the cart id is kept in localStorage and every mutation
 * goes straight to Medusa, which stays authoritative for prices and totals.
 *
 * Every mutation dispatches `cart:updated` on `window` so the header badge and
 * the cart page can react without a framework.
 */
import type { HttpTypes } from "@medusajs/types";
import { medusa, getDefaultRegionId } from "./medusa";
import {
	announce,
	cartItemCount,
	clearCartId,
	readCartId,
	writeCartId,
	CART_UPDATED_EVENT,
	type Cart,
} from "./cart-state";
import { stockText, unitsAvailable } from "./variant-availability";

/**
 * Re-exported so importing `cart.ts` still yields the whole cart API. Anything
 * that needs only these — the header badge does — should import `cart-state.ts`
 * directly and skip the Medusa SDK this module pulls in.
 */
export { cartItemCount, CART_UPDATED_EVENT };
export type { Cart };

/**
 * Medusa does not return per-line totals unless they are asked for — a cart read
 * without this yields `item.total === undefined` and every line renders 0,00 €.
 * Cart-level totals come back regardless.
 */
const CART_FIELDS = "*items,+items.total,+items.subtotal";

/**
 * Whether a failed cart read means the cart is really gone.
 *
 * Only 404/410 are terminal. Treating every failure as terminal — which this
 * did — threw the customer's cart away on a dropped connection, a backend
 * restart, a 500 or a rate-limit response, so a full basket vanished on a
 * transient blip that a retry would have survived.
 */
function isMissingCart(error: unknown): boolean {
	const status = (error as { status?: unknown; statusCode?: unknown } | null)?.status ??
		(error as { statusCode?: unknown } | null)?.statusCode;
	if (status === 404 || status === 410) return true;

	// The SDK does not always surface a numeric status, so fall back to the
	// message Medusa returns for an unknown id. Anything else is treated as
	// transient on purpose: keeping a stale id costs one failed request, while
	// dropping a live one costs the whole basket.
	const message = error instanceof Error ? error.message : "";
	return /\b(404|410)\b/.test(message) || /not found|was not found/i.test(message);
}

/**
 * Fetch the existing cart, or null if there is none.
 *
 * Throws on a transient failure rather than reporting an empty cart, so callers
 * can show "please reload" instead of silently presenting an empty basket.
 */
export async function getCart(): Promise<Cart | null> {
	const id = readCartId();
	if (!id) return null;

	try {
		const { cart } = await medusa.store.cart.retrieve(id, { fields: CART_FIELDS });
		return cart;
	} catch (error) {
		if (isMissingCart(error)) {
			// Cart was completed or deleted server-side — start clean.
			clearCartId();
			return null;
		}
		throw error;
	}
}

export async function getOrCreateCart(): Promise<Cart> {
	const existing = await getCart();
	if (existing) return existing;

	const regionId = await getDefaultRegionId();
	const { cart } = await medusa.store.cart.create({ region_id: regionId });
	writeCartId(cart.id);
	return cart;
}

export async function addLine(variantId: string, quantity = 1): Promise<Cart> {
	const current = await getOrCreateCart();
	const { cart } = await medusa.store.cart.createLineItem(
		current.id,
		{ variant_id: variantId, quantity },
		{ fields: CART_FIELDS },
	);
	announce(cart);
	return cart;
}

export async function updateLine(lineId: string, quantity: number): Promise<Cart> {
	if (quantity < 1) return removeLine(lineId);

	const current = await getOrCreateCart();
	const { cart } = await medusa.store.cart.updateLineItem(
		current.id,
		lineId,
		{ quantity },
		{ fields: CART_FIELDS },
	);
	announce(cart);
	return cart;
}

export async function removeLine(lineId: string): Promise<Cart> {
	const id = readCartId();
	if (!id) throw new Error("No cart to remove a line from.");

	await medusa.store.cart.deleteLineItem(id, lineId);
	const { cart } = await medusa.store.cart.retrieve(id, { fields: CART_FIELDS });
	announce(cart);
	return cart;
}

/** Re-broadcast the current cart, e.g. on first page load. */
export async function refresh(): Promise<Cart | null> {
	const cart = await getCart();
	announce(cart);
	return cart;
}

// --- Stock ---------------------------------------------------------------
//
// Medusa refuses more than there is with an English sentence that names no
// product. These ask what is left, so that the customer can be told.

/** How many of a pack size can still be ordered. */
export async function stockLeft(variantId: string): Promise<number> {
	// The SDK has no method for this route.
	const { variant } = await medusa.client.fetch<{ variant: HttpTypes.StoreProductVariant }>(
		`/store/product-variants/${encodeURIComponent(variantId)}`,
		{ query: { fields: "+inventory_quantity" } },
	);
	return unitsAvailable(variant);
}

/** Why this many could not be added, or null if there are enough of them. */
export async function shortageWhenAdding(
	variantId: string,
	quantity: number,
): Promise<string | null> {
	const [left, cart] = await Promise.all([stockLeft(variantId), getCart()]);
	const inCart = (cart?.items ?? [])
		.filter((item) => item.variant_id === variantId)
		.reduce((sum, item) => sum + item.quantity, 0);
	return left < inCart + quantity ? stockText(left, { inCart }) : null;
}

/** Everything in the cart that asks for more than there is, or null if nothing does. */
export async function shortagesInCart(cart: Cart | null): Promise<string | null> {
	const texts = await Promise.all(
		(cart?.items ?? []).map(async (item) => {
			const left = item.variant_id ? await stockLeft(item.variant_id) : 0;
			return left < item.quantity ? stockText(left, { name: lineName(item) }) : null;
		}),
	);
	const short = texts.filter((text) => text !== null);
	return short.length ? `${short.join(" ")} Bitte passen Sie den Warenkorb an.` : null;
}

/** "BPC-157 10 mg" */
export function lineName(item: HttpTypes.StoreCartLineItem): string {
	return [item.product_title ?? item.title, item.variant_title].filter(Boolean).join(" ");
}

// --- Checkout ------------------------------------------------------------

export type CheckoutAddress = {
	first_name: string;
	last_name: string;
	company: string;
	address_1: string;
	postal_code: string;
	city: string;
	country_code: string;
	phone?: string;
};

/**
 * What the checkout asks for and Medusa has no field for. Kept as metadata, which
 * completing the cart copies to the order, where the admin shows it.
 */
export type CheckoutNotes = {
	/** For invoicing. Empty when the customer gave none. */
	vat_id: string;
	/** When the customer confirmed that they are not a consumer. */
	business_confirmed_at: string;
};

/** Store contact details and address. Billing mirrors shipping, as in the template. */
export async function setCustomerDetails(
	email: string,
	address: CheckoutAddress,
	notes: CheckoutNotes,
): Promise<Cart> {
	const { id } = await getOrCreateCart();
	const { cart } = await medusa.store.cart.update(
		id,
		{
			email,
			shipping_address: address,
			billing_address: address,
			// Medusa merges this into the cart's metadata and drops a key whose value
			// is empty, so a VAT id the customer removed again does not stay behind.
			metadata: notes,
		},
		{ fields: CART_FIELDS },
	);
	announce(cart);
	return cart;
}

/**
 * Put just the delivery country on the cart.
 *
 * Medusa scopes shipping options to the cart's shipping address, so the option
 * list is only correct once the country is stored. The checkout calls this as
 * soon as the country changes and re-lists the options; the full address
 * follows on submit via `setCustomerDetails`.
 */
export async function setDeliveryCountry(countryCode: string): Promise<Cart> {
	const current = await getOrCreateCart();
	const { cart } = await medusa.store.cart.update(
		current.id,
		{ shipping_address: { ...(current.shipping_address ?? {}), country_code: countryCode } },
		{ fields: CART_FIELDS },
	);
	announce(cart);
	return cart;
}

/** Apply a promotion code; Medusa decides whether it is valid. */
export async function applyPromoCode(code: string): Promise<Cart> {
	const current = await getOrCreateCart();
	const { cart } = await medusa.store.cart.update(
		current.id,
		{ promo_codes: [code] },
		{ fields: CART_FIELDS },
	);
	announce(cart);
	return cart;
}

export async function clearPromoCodes(): Promise<Cart> {
	const current = await getOrCreateCart();
	const { cart } = await medusa.store.cart.update(
		current.id,
		{ promo_codes: [] },
		{ fields: CART_FIELDS },
	);
	announce(cart);
	return cart;
}

export async function listShippingOptions(cartId: string) {
	const { shipping_options } = await medusa.store.fulfillment.listCartOptions({
		cart_id: cartId,
	});
	return shipping_options;
}

export async function chooseShippingOption(optionId: string): Promise<Cart> {
	const current = await getOrCreateCart();
	const { cart } = await medusa.store.cart.addShippingMethod(
		current.id,
		{ option_id: optionId },
		{ fields: CART_FIELDS },
	);
	announce(cart);
	return cart;
}

/**
 * Complete the order: payment session with the manual provider (bank transfer),
 * then convert the cart into an order. Returns the created order.
 *
 * The cart id is only cleared once Medusa confirms the order, so a failure
 * mid-way leaves the customer's cart intact.
 */
export async function completeOrder(): Promise<HttpTypes.StoreOrder> {
	const cart = await getOrCreateCart();

	await medusa.store.payment.initiatePaymentSession(cart, {
		provider_id: "pp_system_default",
	});

	const result = await medusa.store.cart.complete(cart.id);

	if (result.type !== "order") {
		const message =
			("error" in result && (result.error as { message?: string })?.message) ||
			"Die Bestellung konnte nicht abgeschlossen werden.";
		throw new Error(message);
	}

	clearCartId();
	announce(null);
	return result.order;
}
