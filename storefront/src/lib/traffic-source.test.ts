/**
 * What Google Analytics is told about how a visitor arrived.
 *
 * Two regressions are guarded here, in opposite directions. Until 2026-12-31 the
 * referrer and the campaign labels were dropped completely, so every visit was
 * reported as "direct". Sending them unfiltered would be worse: addresses in
 * this shop can carry an order id, which must not reach a third party.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { measuredLocation, measuredReferrer } from "./traffic-source.ts";

const HOST = "peptideeinkaufen.de";
const SHOP = `https://${HOST}`;

test("a page address is reported without query string and fragment", () => {
	assert.equal(measuredLocation(`${SHOP}/produkte/`), `${SHOP}/produkte/`);
	assert.equal(
		measuredLocation(`${SHOP}/produkte/?q=bpc&sort=price&id=order_01ABC#liste`),
		`${SHOP}/produkte/`,
	);
});

test("campaign labels are kept, everything next to them is dropped", () => {
	assert.equal(
		measuredLocation(
			`${SHOP}/?id=order_01ABC&utm_source=chatgpt.com&email=a%40b.de&utm_medium=referral&gclid=XYZ&fbclid=XYZ`,
		),
		`${SHOP}/?utm_source=chatgpt.com&utm_medium=referral`,
	);
	assert.equal(measuredLocation(`${SHOP}/?utm_source=&UTM_SOURCE=x&utm_other=y`), `${SHOP}/`);
});

test("a label cannot smuggle in a second parameter", () => {
	const sent = new URL(measuredLocation(`${SHOP}/?utm_campaign=a%26id%3Dorder_01ABC%23b`));
	assert.deepEqual([...sent.searchParams.keys()], ["utm_campaign"]);
	assert.equal(sent.hash, "");
});

test("another website is reported by its host only", () => {
	assert.equal(measuredReferrer("https://www.google.com/", HOST), "https://www.google.com/");
	assert.equal(
		measuredReferrer("https://user:secret@forum.example:8443/thread/7?token=abc#p3", HOST),
		"https://forum.example/",
	);
	// Android apps name themselves this way, for example the Google app.
	assert.equal(
		measuredReferrer("android-app://com.google.android.googlequicksearchbox/", HOST),
		"android-app://com.google.android.googlequicksearchbox/",
	);
});

test("our own pages are never reported as a source", () => {
	for (const referrer of [
		`${SHOP}/bestellung/?id=order_01ABC`,
		`${SHOP}/kasse/`,
		`https://www.${HOST}/`,
		`https://admin.${HOST}/app/orders/order_01ABC`,
	]) {
		assert.equal(measuredReferrer(referrer, HOST), "", referrer);
	}
	assert.equal(measuredReferrer("http://localhost:4321/bestellung/?id=x", "localhost"), "");
	// A different site whose name merely ends the same way is a source.
	assert.equal(measuredReferrer(`https://not${HOST}/x`, HOST), `https://not${HOST}/`);
});

test("a missing or unreadable referrer is empty instead of an error", () => {
	// An error here would also stop the consent dialog, which starts analytics
	// before it opens.
	for (const referrer of ["", "about:blank", "null", "google.com"]) {
		assert.equal(measuredReferrer(referrer, HOST), "", referrer);
	}
});

test("the privacy page describes what is sent", () => {
	const page = readFileSync(new URL("../pages/datenschutz.astro", import.meta.url), "utf8").replace(
		/\s+/g,
		" ",
	);
	assert.match(page, /Kampagnenangaben, also Parameter, die mit „utm_“ beginnen/);
	assert.match(page, /\(Referrer\); übermittelt wird nur ihr Name/);
	// Sent by GA4's own "Site search" measurement, not by our code.
	assert.match(page, /Suchbegriffe, die Sie in unsere Suche eingeben/);
});
