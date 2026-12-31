/**
 * What the order pages say about payment and shipping.
 *
 * Both states are Medusa's own, the ones the admin shows. This module only puts
 * them into German, so the customer and the shop cannot be told different things.
 */

import { el } from "./dom.ts";

export interface OrderProgress {
	status?: string | null;
	payment_status?: string | null;
	fulfillment_status?: string | null;
}

/** One parcel that has left, as `/store/order-lookup` returns it. */
export interface Shipment {
	shipped_at: string;
	tracking: Array<{ number: string | null; url: string | null }>;
}

/** Any other state means the shop has not confirmed the money yet. */
const PAYMENT: Record<string, string> = {
	captured: "Eingegangen",
	partially_captured: "Teilweise eingegangen",
	refunded: "Erstattet",
	partially_refunded: "Teilweise erstattet",
	canceled: "Storniert",
};

/** Any other state means no parcel has left yet. */
const SHIPPING: Record<string, string> = {
	shipped: "Versendet",
	partially_shipped: "Teilweise versendet",
	delivered: "Zugestellt",
	partially_delivered: "Teilweise zugestellt",
};

export function orderStatus(order: OrderProgress): { payment: string; shipping: string } {
	const canceled = order.status === "canceled";
	return {
		payment: PAYMENT[order.payment_status ?? ""] ?? (canceled ? "Storniert" : "Offen"),
		shipping: canceled
			? "Storniert"
			: (SHIPPING[order.fulfillment_status ?? ""] ?? "Noch nicht versendet"),
	};
}

/**
 * Whether the customer still has to transfer the order total. Not after a part
 * payment either: the payment details state the full amount.
 */
export function paymentDue(order: OrderProgress): boolean {
	return orderStatus(order).payment === "Offen";
}

/** Fill `OrderStatus.astro`, and hide the payment details once nothing is due. */
export function showOrderStatus(
	root: ParentNode,
	order: OrderProgress,
	shipments: Shipment[] = [],
): void {
	const { payment, shipping } = orderStatus(order);
	root.querySelector("[data-status-payment]")!.textContent = payment;
	root.querySelector("[data-status-shipping]")!.textContent = shipping;
	root.querySelector<HTMLElement>("[data-payment]")!.hidden = !paymentDue(order);

	const parcels = root.querySelector<HTMLElement>("[data-parcels]")!;
	parcels.hidden = shipments.length === 0;
	parcels.replaceChildren(...shipments.map(parcel));
}

function parcel({ shipped_at, tracking }: Shipment): HTMLLIElement {
	const item = el("li", `Sendung vom ${formatDate(shipped_at)}`);
	for (const { number, url } of tracking) {
		const label = number ? `Sendungsnummer ${number}` : "Sendung verfolgen";
		item.append(" · ", url ? trackingLink(label, url) : label);
	}
	return item;
}

function trackingLink(label: string, url: string): HTMLAnchorElement {
	const link = el("a", label);
	link.href = url;
	link.target = "_blank";
	// The carrier need not learn which shop the parcel came from.
	link.rel = "noreferrer";
	return link;
}

/** `30. Dezember 2026`, in German time like the emails, wherever it is read. */
export function formatDate(date: string | Date): string {
	return new Intl.DateTimeFormat("de-DE", {
		dateStyle: "long",
		timeZone: "Europe/Berlin",
	}).format(new Date(date));
}
