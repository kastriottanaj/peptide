/**
 * Pack sizes are listed from small to large on every page.
 *
 * Medusa returns variants in no useful order. The product pages showed
 * "10 mg / 5 mg / 15 mg" until 2026-12-30.
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { withSortedSizes } from "./pack-size.ts";

const sorted = (...titles: Array<string | null>) =>
	withSortedSizes({ variants: titles.map((title) => ({ title })) }).variants.map(
		(variant) => variant.title,
	);

test("sizes are ordered by amount, not by text", () => {
	assert.deepEqual(sorted("10 mg", "5 mg", "15 mg"), ["5 mg", "10 mg", "15 mg"]);
	assert.deepEqual(sorted("100 mg", "50 mg"), ["50 mg", "100 mg"]);
	assert.deepEqual(sorted("5 mg", "2,5 mg", "2.4mg"), ["2.4mg", "2,5 mg", "5 mg"]);
	assert.deepEqual(sorted("30 ml", "10 ml"), ["10 ml", "30 ml"]);
});

test("the unit counts, whichever way it is written", () => {
	assert.deepEqual(sorted("1 mg", "500 \u00b5g", "100 \u03bcg", "250 mcg"), [
		"100 \u03bcg",
		"250 mcg",
		"500 \u00b5g",
		"1 mg",
	]);
	assert.deepEqual(sorted("1 g", "500 mg"), ["500 mg", "1 g"]);
});

test("titles without an amount stay last, in the order they came", () => {
	assert.deepEqual(sorted("Set B", null, "10 mg", "Set A"), ["10 mg", "Set B", null, "Set A"]);
});

test("the product passed in is left alone", () => {
	const product = { handle: "x", variants: [{ title: "10 mg" }, { title: "5 mg" }] };
	assert.equal(withSortedSizes(product).handle, "x");
	assert.equal(product.variants[0].title, "10 mg");
	assert.deepEqual(withSortedSizes({ variants: null }), { variants: null });
});

const PRODUCTS = fileURLToPath(new URL("../../dist/produkte/", import.meta.url));
const skip = existsSync(PRODUCTS) ? false : "no dist/ — run `npm run build` first";

test("built product pages list their sizes from small to large", { skip }, () => {
	let compared = 0;
	for (const entry of readdirSync(PRODUCTS, { withFileTypes: true })) {
		if (!entry.isDirectory()) continue;
		const html = readFileSync(join(PRODUCTS, entry.name, "index.html"), "utf8");
		const sizes = [...html.matchAll(/class="atc__size-title"[^>]*>([^<]+)</g)].map((m) => m[1]);
		assert.ok(sizes.length > 0, `${entry.name}: no pack sizes found`);
		assert.deepEqual(sizes, sorted(...sizes), entry.name);
		if (sizes.length > 1) compared += 1;
	}
	assert.ok(compared > 0, "no product with more than one size was checked");
});
