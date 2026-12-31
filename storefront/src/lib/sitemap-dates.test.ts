/**
 * The dates in the sitemaps, written by `scripts/sitemap-dates.mjs` in a deploy.
 *
 * Until 2026-12-31 every page carried the time of the last build, so each deploy
 * told the search engines that the whole shop had changed.
 */

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../../scripts/sitemap-dates.mjs", import.meta.url));
const DIST = fileURLToPath(new URL("../../dist", import.meta.url));
const SITE = "https://peptideeinkaufen.de";
const BUILD = "2026-12-31T00:00:00.000Z";
const EARLIER = "2026-08-01T00:00:00.000Z";
const ARTICLE = "2026-07-27T00:00:00.000Z";

const PAGE = `<html><head><title>FAQ</title><link rel="stylesheet" href="/_astro/a.css">
<script type="application/ld+json">{"@graph":[{"@type":"Organization","telephone":"+49 1"},{"@type":"FAQPage","name":"FAQ"}]}</script></head>
<body><header>Menü</header><main class="x"><h1>Fragen</h1><a href="/contact/">Kontakt</a></main>
<footer>© 2026</footer></body></html>`;

const urlset = (path: string, date: string) =>
	`<urlset><url><loc>${SITE}${path}</loc><lastmod>${date}</lastmod></url></urlset>`;

/** A small built shop in a folder of its own, and the script to run on it. */
function shop(t: TestContext) {
	const root = mkdtempSync(join(tmpdir(), "sitemap-dates-"));
	t.after(() => rmSync(root, { recursive: true }));
	const dist = join(root, "dist");
	const state = join(root, "state.json");

	const write = (file: string, content: string) => {
		mkdirSync(dirname(join(dist, file)), { recursive: true });
		writeFileSync(join(dist, file), content);
	};
	const names = ["pages", "products", "wissen"].map((name) => `sitemap-${name}.xml`);
	write(names[0], urlset("/faq/", BUILD));
	write(names[1], urlset("/produkte/bpc-157/", BUILD));
	write(names[2], urlset("/wissen/", ARTICLE));
	write(
		"sitemap.xml",
		`<sitemapindex>${names
			.map((name) => `<sitemap><loc>${SITE}/${name}</loc><lastmod>${BUILD}</lastmod></sitemap>`)
			.join("")}</sitemapindex>`,
	);
	write("faq/index.html", PAGE);
	write("produkte/bpc-157/index.html", PAGE);

	return {
		write,
		run: () => execFileSync(process.execPath, [SCRIPT, "--dist", dist, "--state", state]),
		/** Pretend that the last deploy was a while ago. */
		age: () => {
			const pages = JSON.parse(readFileSync(state, "utf8"));
			for (const page of Object.values<{ date: string }>(pages)) page.date = EARLIER;
			writeFileSync(state, JSON.stringify(pages));
		},
		dates: (file: string) =>
			Array.from(
				readFileSync(join(dist, file), "utf8").matchAll(/<lastmod>([^<]*)</g),
				([, date]) => date,
			),
	};
}

test("only a page that changed gets a new date", (t) => {
	const { write, run, age, dates } = shop(t);
	run();
	age();

	write("faq/index.html", PAGE.replace("Fragen", "Häufige Fragen"));
	run();
	assert.ok(dates("sitemap-pages.xml")[0] > BUILD, "the changed page");
	assert.deepEqual(dates("sitemap-products.xml"), [EARLIER], "the other one");
});

test("a link, a description and structured data count as well", (t) => {
	const { write, run, age, dates } = shop(t);
	for (const changed of [
		PAGE.replace("/contact/", "/support/anfrage/"),
		PAGE.replace("<link", '<meta name="description" content="Antworten"><link'),
		PAGE.replace('"name":"FAQ"', '"name":"Häufige Fragen"'),
	]) {
		write("faq/index.html", PAGE);
		run();
		age();
		write("faq/index.html", changed);
		run();
		assert.ok(dates("sitemap-pages.xml")[0] > BUILD, changed);
	}
});

test("what every page repeats is no change of the page", (t) => {
	const { write, run, age, dates } = shop(t);
	run();
	age();

	write(
		"faq/index.html",
		PAGE.replace("Menü", "Menü neu")
			.replace("2026", "2027")
			.replace("+49 1", "+49 2")
			.replace("a.css", "b.css")
			.replace('class="x"', 'class="y"'),
	);
	run();
	assert.deepEqual(dates("sitemap-pages.xml"), [EARLIER]);
});

test("the index names the newest date of each sitemap, and articles keep their own", (t) => {
	const { write, run, age, dates } = shop(t);
	run();
	age();

	write("produkte/bpc-157/index.html", PAGE.replace("Fragen", "BPC-157"));
	run();
	const [pages, products, wissen] = dates("sitemap.xml");
	assert.equal(pages, EARLIER);
	assert.equal(products, dates("sitemap-products.xml")[0]);
	assert.equal(wissen, ARTICLE);
	assert.deepEqual(dates("sitemap-wissen.xml"), [ARTICLE]);
});

test("the script can read every page of the real build", { skip: !existsSync(DIST) }, (t) => {
	const root = mkdtempSync(join(tmpdir(), "sitemap-dates-"));
	t.after(() => rmSync(root, { recursive: true }));
	cpSync(DIST, join(root, "dist"), { recursive: true });
	const state = join(root, "state.json");
	execFileSync(process.execPath, [SCRIPT, "--dist", join(root, "dist"), "--state", state]);

	const listed = ["sitemap-pages.xml", "sitemap-products.xml"].flatMap((name) =>
		Array.from(
			readFileSync(join(DIST, name), "utf8").matchAll(/<url><loc>([^<]*)</g),
			([, loc]) => loc,
		),
	);
	assert.deepEqual(Object.keys(JSON.parse(readFileSync(state, "utf8"))), listed);
});
