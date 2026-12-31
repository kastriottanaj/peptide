#!/usr/bin/env node
/**
 * Writes into the built sitemaps when each page last changed.
 *
 *   node scripts/sitemap-dates.mjs --state <file> [--dist <dir>]
 *
 * The build cannot know that. It sees the pages as they are, not as they were, and
 * dates them all with its own time. Google compares such a date with the page and
 * stops using the dates of a site that are wrong too often.
 *
 * So the deploy runs this between the build and the upload. The state file holds a
 * fingerprint and a date for every page of the previous deploy: a page with the same
 * fingerprint keeps its date, any other gets the current time.
 *
 * Articles and glossary entries are left alone. Their date is part of the text, and
 * the page shows it.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const { values: options } = parseArgs({
	options: {
		state: { type: "string" },
		dist: { type: "string", default: fileURLToPath(new URL("../dist", import.meta.url)) },
	},
});
if (!options.state) {
	console.error("Usage: node scripts/sitemap-dates.mjs --state <file> [--dist <dir>]");
	process.exit(1);
}

const SITEMAPS = ["sitemap-pages.xml", "sitemap-products.xml"];
const LASTMOD = /<lastmod>([^<]*)<\/lastmod>/g;

const read = (name) => readFileSync(join(options.dist, name), "utf8");
const locOf = (entry) => new URL(/<loc>([^<]*)<\/loc>/.exec(entry)[1]);

/**
 * What counts as a change: title, description, structured data, and inside <main>
 * the text, the link targets and the picture descriptions. What every page repeats
 * does not count: menu, footer, the company's own data, and the names of style and
 * script files.
 */
function fingerprint(html) {
	const head = html.match(/<title>[^<]*<\/title>|<meta name="description"[^>]*>/g);
	const data = Array.from(
		html.matchAll(/<script type="application\/ld\+json"[^>]*>([^<]*)<\/script>/g),
		([, json]) => JSON.parse(json)["@graph"].filter((node) => node["@type"] !== "Organization"),
	);
	const main = /<main[\s>][^]*<\/main>/
		.exec(html)[0]
		.replace(/<(script|style)\b[^]*?<\/\1>/g, "")
		.replace(/<[^>]*>/g, (tag) => ` ${tag.match(/\s(href|alt)="[^"]*"/g) ?? ""} `)
		.replace(/\s+/g, " ");
	return createHash("sha256")
		.update(JSON.stringify([head, data, main]))
		.digest("hex")
		.slice(0, 16);
}

const previous = existsSync(options.state) ? JSON.parse(readFileSync(options.state, "utf8")) : {};
const now = new Date().toISOString();
const pages = {};
const output = {};

for (const name of SITEMAPS) {
	output[name] = read(name).replace(/<url>[^]*?<\/url>/g, (entry) => {
		const { href, pathname } = locOf(entry);
		const hash = fingerprint(read(join(decodeURIComponent(pathname), "index.html")));
		const date = previous[href]?.hash === hash ? previous[href].date : now;
		pages[href] = { hash, date };
		return entry.replace(LASTMOD, `<lastmod>${date}</lastmod>`);
	});
}

// The index gives every sitemap the newest date in it.
output["sitemap.xml"] = read("sitemap.xml").replace(/<sitemap>[^]*?<\/sitemap>/g, (entry) => {
	const name = locOf(entry).pathname.slice(1);
	const dates = Array.from((output[name] ?? read(name)).matchAll(LASTMOD), ([, date]) => date);
	return dates.length ? entry.replace(LASTMOD, `<lastmod>${dates.sort().at(-1)}</lastmod>`) : entry;
});

for (const [name, xml] of Object.entries(output)) writeFileSync(join(options.dist, name), xml);
writeFileSync(options.state, `${JSON.stringify(pages, null, 2)}\n`);

const changed = Object.keys(pages).filter((page) => pages[page].date === now);
console.log(`[sitemap] ${Object.keys(pages).length} pages, ${changed.length} changed since the last deploy`);
for (const page of changed) console.log(`[sitemap]   ${page}`);
