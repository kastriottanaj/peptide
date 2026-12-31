/**
 * The summaries in the cart, the checkout and on the order pages: what they show
 * has to add up to the cent, because a customer transfers the amount by hand.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { asShown, formatEur, goodsDiscount, PAYMENT_TERM_DAYS } from "./pricing.ts";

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

test("the confirmation email gives as long to pay as the pages do", () => {
	const email = readFileSync(
		new URL("../../../backend/apps/backend/src/lib/order-email/render.ts", import.meta.url),
		"utf8",
	);
	assert.match(email, new RegExp(`PAYMENT_TERM_DAYS = ${PAYMENT_TERM_DAYS}\\b`));
});
