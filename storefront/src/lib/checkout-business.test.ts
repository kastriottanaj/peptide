/**
 * The shop sells to businesses only, so the checkout must ask who is buying and the
 * order must keep the answer. See docs/specs/2026-08-15-b2b-only.md.
 *
 * Reads the source: the form is not in `dist/` while ordering is paused.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

const read = (path: string) =>
	readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), "utf8");

const checkout = read("pages/kasse.astro");
const field = (name: string) =>
	[...checkout.matchAll(/<input\b[^>]*>/g)]
		.map(([tag]) => tag)
		.find((tag) => tag.includes(`name="${name}"`)) ?? "";

test("the checkout requires a company name and the business confirmation", () => {
	assert.match(field("company"), /\srequired\s/);
	assert.match(field("business"), /\srequired\s/);
});

test("the VAT id stays optional, because not every business has one", () => {
	assert.ok(field("vat_id"), "the field is gone");
	assert.doesNotMatch(field("vat_id"), /required/);
});

test("the note on the company field is announced with it", () => {
	const id = /aria-describedby="([^"]+)"/.exec(field("company"))?.[1];
	assert.ok(id && checkout.includes(`id="${id}"`), "the field points to no note");
});

test("the order keeps the time of the confirmation, and Datenschutz says so", () => {
	assert.match(checkout, /business_confirmed_at: new Date\(\)\.toISOString\(\)/);
	assert.match(read("lib/cart.ts"), /metadata: notes/);
	assert.match(
		read("pages/datenschutz.astro").replace(/\s+/g, " "),
		/speichern wir außerdem den Zeitpunkt, zu dem Sie bestätigt haben, dass Sie geschäftlich bzw\. institutionell bestellen/,
	);
});
