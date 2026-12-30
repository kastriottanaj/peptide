/**
 * The status a customer reads on the order pages, for every state Medusa can
 * report. What matters most is the payment block: it must be there while money
 * is due and gone as soon as it is not, or a customer pays twice.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { orderStatus, paymentDue } from "./order-status.ts";

/** Every value of Medusa's `getLastPaymentStatus`. */
const PAYMENT_STATES: Array<[state: string, text: string, due: boolean]> = [
	["not_paid", "Offen", true],
	["awaiting", "Offen", true],
	["authorized", "Offen", true],
	["partially_authorized", "Offen", true],
	["requires_action", "Offen", true],
	["captured", "Eingegangen", false],
	["partially_captured", "Teilweise eingegangen", false],
	["refunded", "Erstattet", false],
	["partially_refunded", "Teilweise erstattet", false],
	["canceled", "Storniert", false],
];

/** Every value of Medusa's `getLastFulfillmentStatus`. */
const SHIPPING_STATES: Array<[state: string, text: string]> = [
	["not_fulfilled", "Noch nicht versendet"],
	["partially_fulfilled", "Noch nicht versendet"],
	["fulfilled", "Noch nicht versendet"],
	["canceled", "Noch nicht versendet"],
	["partially_shipped", "Teilweise versendet"],
	["shipped", "Versendet"],
	["partially_delivered", "Teilweise zugestellt"],
	["delivered", "Zugestellt"],
];

test("every payment state has a text, and only an open one asks for money", () => {
	for (const [payment_status, text, due] of PAYMENT_STATES) {
		const order = { status: "pending", payment_status };
		assert.equal(orderStatus(order).payment, text, payment_status);
		assert.equal(paymentDue(order), due, payment_status);
	}
});

test("every shipping state has a text", () => {
	for (const [fulfillment_status, text] of SHIPPING_STATES) {
		const order = { status: "pending", fulfillment_status };
		assert.equal(orderStatus(order).shipping, text, fulfillment_status);
	}
});

test("a canceled order asks for no money, whatever its payment says", () => {
	const order = { status: "canceled", payment_status: "authorized" };

	assert.deepEqual(orderStatus(order), { payment: "Storniert", shipping: "Storniert" });
	assert.equal(paymentDue(order), false);
	assert.equal(
		orderStatus({ status: "canceled", payment_status: "refunded" }).payment,
		"Erstattet",
	);
});

test("an order stored before the first reload counts as open", () => {
	// The copy the checkout hands to the confirmation page carries no statuses.
	assert.equal(paymentDue({}), true);
});
