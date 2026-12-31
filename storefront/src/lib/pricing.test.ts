/**
 * The summaries in the cart, the checkout and on the order pages: what they show
 * has to add up to the cent, because a customer transfers the amount by hand.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
	asShown,
	cartTotals,
	formatEur,
	goodsDiscount,
	lineTotal,
	PAYMENT_TERM_DAYS,
	QUANTITY_DISCOUNT_TIERS,
	QUANTITY_OFFERS,
} from "./pricing.ts";

test("an amount is rounded the way it is shown", () => {
	// 5 × 29,90 € with 7 % off. toFixed() makes 139.03 of it.
	assert.match(formatEur(139.035), /^139,04\s€$/);
	assert.equal(asShown(139.035), 139.04);
	assert.equal(asShown(1234.5), 1234.5);
});

test("the discount is the difference between the two amounts shown", () => {
	assert.equal(formatEur(goodsDiscount(149.5, 139.035)), formatEur(10.46));
	assert.equal(goodsDiscount(109.9, 109.9), 0, "waived shipping is not a discount on the goods");
});

test("the purchase box quotes a line to the cent as Medusa charges it", () => {
	assert.equal(lineTotal(29.9, 1), 29.9);
	assert.equal(lineTotal(29.9, 3), 87.009);
	assert.equal(lineTotal(29.9, 5), 139.035);
	assert.match(formatEur(lineTotal(29.9, 5)), /^139,04\s€$/);
	assert.equal(lineTotal(49.9, 99), 4199.085);
});

test("every quantity offered with a discount is where a tier starts", () => {
	const [single, ...discounted] = QUANTITY_OFFERS;
	assert.equal(single, 1);
	const tiers = QUANTITY_DISCOUNT_TIERS.map(([minimum]) => minimum);
	for (const quantity of discounted) assert.ok(tiers.includes(quantity), String(quantity));
});

/** As Medusa returns a cart that has not been to the checkout yet. */
const cart = (goods: { item_subtotal: number; item_total: number }) => ({
	...goods,
	shipping_methods: [],
	shipping_total: 0,
	total: goods.item_total,
});

test("a new cart already quotes shipping, and none from 100 € on", () => {
	assert.deepEqual(cartTotals(cart({ item_subtotal: 89.7, item_total: 87.009 })), {
		subtotal: 89.7,
		discount: goodsDiscount(89.7, 87.009),
		goods: 87.009,
		untilFreeShipping: 100 - 87.009,
		shipping: 10,
		total: 97.009,
	});

	const free = cartTotals(cart({ item_subtotal: 100, item_total: 100 }));
	assert.deepEqual([free.untilFreeShipping, free.shipping, free.total], [0, 0, 100]);
});

test("the discount counts before free shipping does", () => {
	const totals = cartTotals(cart({ item_subtotal: 104.7, item_total: 99.8 }));
	assert.equal(totals.shipping, 10);
	assert.equal(formatEur(totals.untilFreeShipping), formatEur(0.2));
});

test("once the checkout has set a shipping option, Medusa's figures count", () => {
	const totals = cartTotals({
		item_subtotal: 50,
		item_total: 50,
		shipping_methods: [{}] as never,
		shipping_total: 20,
		total: 70,
	});
	assert.deepEqual([totals.shipping, totals.total], [20, 70]);
});

test("the confirmation email gives as long to pay as the pages do", () => {
	const email = readFileSync(
		new URL("../../../backend/apps/backend/src/lib/order-email/render.ts", import.meta.url),
		"utf8",
	);
	assert.match(email, new RegExp(`PAYMENT_TERM_DAYS = ${PAYMENT_TERM_DAYS}\\b`));
});
