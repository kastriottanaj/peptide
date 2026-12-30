/**
 * Every menu entry can be reached on a phone.
 *
 * Until 2026-12-30 the links sat in a row that only scrolled sideways. A phone
 * showed "Shop" and "Wissen", and four entries were hidden behind the cart.
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const DIST = fileURLToPath(new URL("../../dist/", import.meta.url));
const skip = existsSync(DIST) ? false : "no dist/ — run `npm run build` first";

const ENTRIES = [
	["/produkte/", "Shop"],
	["/wissen/", "Wissen"],
	["/wissen/reinheit-und-coa/", "Zertifikate"],
	["/tools/", "Tools"],
	["/stack-builder/", "Stack-Builder"],
	["/contact/", "Support"],
];

function files(extension: string, dir = DIST): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return files(extension, path);
		return entry.name.endsWith(extension) ? [path] : [];
	});
}

test("the menu button opens a list with every entry, on every page", { skip }, () => {
	const pages = files(".html");
	assert.ok(pages.length > 40, `only ${pages.length} pages found`);

	for (const page of pages) {
		const html = readFileSync(page, "utf8");
		const buttons = [...html.matchAll(/<button[^>]*\bpopovertarget="([^"]+)"[^>]*>/g)];
		assert.equal(buttons.length, 1, page);
		assert.match(buttons[0][0], /aria-label="Menü"/, page);

		const list = new RegExp(`<ul[^>]*\\bid="${buttons[0][1]}"[^>]*\\bpopover\\b[^>]*>(.*?)</ul>`, "s");
		const links = [...(list.exec(html)?.[1] ?? "").matchAll(/<a[^>]*href="([^"]+)"[^>]*>([^<]+)</g)];
		assert.deepEqual(links.map(([, href, name]) => [href, name]), ENTRIES, page);
	}
});

test("the position for Safari before 26 survives the build", { skip }, () => {
	// Minifiers may drop the first of two `top` values.
	const css = files(".css").map((path) => readFileSync(path, "utf8")).join("\n");
	assert.match(css, /top:var\(--menu-top,[^)]*\);top:anchor\(bottom\)/);
});
