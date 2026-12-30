/**
 * A product card shows one pack size and one price, and the two have to belong
 * together. Until 2026-12-30 the size was the first one in the catalog and the
 * price the lowest one, so a card could show "10 mg" at the price of 5 mg.
 *
 * Skipped when `dist/` is absent — `npm test` must not require a build (which
 * needs the Medusa backend on :9000). Run `npm run build` first to exercise it.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const DIST = fileURLToPath(new URL("../../dist/", import.meta.url));
const skip = existsSync(DIST) ? false : "no dist/ — run `npm run build` first";

interface SearchDoc {
	type: string;
	url: string;
	variants?: Array<{ title: string; price: string | null }>;
}

const read = (path: string) => readFileSync(join(DIST, path), "utf8");

const textOf = (html: string, className: string) =>
	new RegExp(`class="${className}"[^>]*>([^<]*)<`).exec(html)?.[1].trim();

test("every product card shows a pack size at that size's own price", { skip }, () => {
	const index = JSON.parse(read("api/search.json")) as { results: SearchDoc[] };
	const variantsByPath = new Map(
		index.results
			.filter((doc) => doc.type === "produkt")
			.map((doc) => [new URL(doc.url).pathname, doc.variants ?? []]),
	);
	const listings = [
		"produkte",
		...readdirSync(join(DIST, "kategorie")).map((handle) => `kategorie/${handle}`),
	];
	let checked = 0;

	for (const listing of listings) {
		const cards = read(`${listing}/index.html`).match(
			/<article class="pcard"[\s\S]*?<\/article>/g,
		);
		for (const card of cards ?? []) {
			const path = /href="(\/produkte\/[^"]+)"/.exec(card)?.[1] ?? "";
			const size = textOf(card, "pcard__dosage");
			const variant = variantsByPath.get(path)?.find(({ title }) => title === size);

			assert.equal(
				textOf(card, "pcard__price"),
				variant?.price ?? undefined,
				`/${listing}/: ${path} shows ${size}`,
			);
			checked += 1;
		}
	}

	assert.ok(checked > 0, "no product card found in the build");
});
