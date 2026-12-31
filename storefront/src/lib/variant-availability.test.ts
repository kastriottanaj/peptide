/** A customer who asks for more than is in stock learns how many are left. */
import assert from "node:assert/strict";
import test from "node:test";
import { isVariantAvailable, stockText, unitsAvailable } from "./variant-availability.ts";

test("a size that is not counted, or may be backordered, never runs out", () => {
	assert.equal(unitsAvailable({ manage_inventory: false, allow_backorder: false }), Infinity);
	assert.equal(
		unitsAvailable({ manage_inventory: true, allow_backorder: true, inventory_quantity: 0 }),
		Infinity,
	);
});

test("a counted size is available while some are left", () => {
	const counted = (inventory_quantity?: number) => ({
		manage_inventory: true,
		allow_backorder: false,
		inventory_quantity,
	});

	assert.equal(unitsAvailable(counted(3)), 3);
	assert.equal(isVariantAvailable(counted(1)), true);
	for (const none of [0, -2, undefined]) {
		assert.equal(unitsAvailable(counted(none)), 0);
		assert.equal(isVariantAvailable(counted(none)), false);
	}
});

test("the text names the number, the size and what is already in the cart", () => {
	assert.equal(stockText(0), "Diese Packgröße ist derzeit ausverkauft.");
	assert.equal(stockText(1), "Davon ist nur noch 1 Stück auf Lager.");
	assert.equal(
		stockText(2, { inCart: 1 }),
		"Davon sind nur noch 2 Stück auf Lager. 1 Stück liegt bereits in Ihrem Warenkorb.",
	);
	assert.equal(stockText(0, { name: "BPC-157 10 mg" }), "BPC-157 10 mg ist derzeit ausverkauft.");
	assert.equal(
		stockText(5, { name: "BPC-157 10 mg" }),
		"Von BPC-157 10 mg sind nur noch 5 Stück auf Lager.",
	);
});
