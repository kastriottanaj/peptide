/**
 * What has to hold on the way from a product to the order.
 * See docs/specs/2026-12-31-purchase-journey.md.
 *
 * The checks of the built pages know both kinds of build: with ordering open, and with
 * ordering closed, as in production until the owner reopens it.
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../", import.meta.url));
const DIST = fileURLToPath(new URL("../../dist/", import.meta.url));

const source = (file: string) => readFileSync(join(SRC, file), "utf8");
const page = (path: string) => readFileSync(join(DIST, path, "index.html"), "utf8");

const checkout = source("pages/kasse.astro");
const tags = (html: string, name: string) =>
	[...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, "g"))].map(([tag]) => tag);

test("no box in the checkout is ticked in advance", () => {
	const boxes = tags(checkout, "input").filter((tag) => tag.includes('type="checkbox"'));

	assert.equal(boxes.length, 2);
	for (const box of boxes) assert.doesNotMatch(box, /\schecked/);
});

test("the button that orders says so, and waits for the total", () => {
	const submit = /<button[^>]*type="submit"[^>]*>([^<]*)</g;
	const [[tag, label], ...others] = [...checkout.matchAll(submit)];

	assert.deepEqual(others, []);
	assert.equal(label.trim(), "Zahlungspflichtig bestellen");
	assert.match(tag, /\sdisabled/);
});

test("the note of the customer is part of what the privacy page names", () => {
	assert.match(checkout, /name="order_note"/);
	assert.match(source("pages/datenschutz.astro"), /Bestellnotiz/);
});

test("reading a page does not load the Medusa client", () => {
	// `lib/cart.ts` brings its 141 kB along, and `lib/cart-view.ts` brings that.
	for (const file of [
		"layouts/BaseLayout.astro",
		"components/CartDrawer.astro",
		"components/AddToCart.astro",
	]) {
		assert.doesNotMatch(source(file), /from "\.\.\/lib\/(cart|cart-view|medusa)"/, file);
	}
});

const built = existsSync(DIST);
const open = built && page("kasse").includes("Zahlungspflichtig bestellen");
const products = built
	? readdirSync(join(DIST, "produkte"), { withFileTypes: true })
			.filter((entry) => entry.isDirectory())
			.map((entry) => `produkte/${entry.name}`)
	: [];

const skipUnless = (wanted: boolean, kind: string) =>
	!built ? "no dist/ — run `npm run build` first" : wanted ? false : `not a build with ordering ${kind}`;

test("while ordering is closed, nothing leads to the checkout", { skip: skipUnless(!open, "closed") }, () => {
	assert.ok(products.length > 0);
	for (const path of ["", "warenkorb", "kasse", ...products]) {
		const html = page(path);
		assert.doesNotMatch(html, /data-cart-drawer|data-add-to-cart/, path);
		assert.doesNotMatch(html, /href="\/kasse\/"/, path);
	}
});

test("an open shop offers the choice before the documents", { skip: skipUnless(open, "open") }, () => {
	assert.ok(products.length > 0);
	for (const path of products) {
		const html = page(path);
		const box = html.indexOf("data-add-to-cart");
		assert.ok(box > 0, `${path}: no purchase box`);
		assert.ok(box < html.indexOf('id="coa-docs-heading"'), path);
		assert.ok(html.includes('id="auswahl"'), `${path}: the bar on phones leads nowhere`);
	}
});

test("the panel is on every page but those that show the cart", { skip: skipUnless(open, "open") }, () => {
	const withPanel = (path: string) => page(path).includes("data-cart-drawer");

	for (const path of ["", "produkte", "bestellung", ...products]) assert.ok(withPanel(path), path);
	for (const path of ["warenkorb", "kasse"]) assert.ok(!withPanel(path), path);
});
