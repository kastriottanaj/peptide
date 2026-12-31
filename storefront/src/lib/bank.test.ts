/**
 * The order pages show an account that only the backend knows. Three rules are
 * pinned here:
 *
 * 1. The storefront never contains the account. A static page is readable by
 *    anyone, whether or not they have an order.
 * 2. A customer never faces payment fields without an account and without being
 *    told not to transfer yet.
 * 3. What a copy button copies is what a banking app accepts, and there is no
 *    button where there is nothing to copy.
 *
 * The built-output check is skipped without `dist/`, since `npm test` must not
 * require a build.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	showAmountAndReference,
	showBankDetails,
	showDeadline,
	showTransferReport,
	type BankDetails,
} from "./bank.ts";

const STOREFRONT = fileURLToPath(new URL("../../", import.meta.url));
const DIST = join(STOREFRONT, "dist");
const skip = existsSync(DIST) ? false : "no dist/ — run `npm run build` first";

const BANK: BankDetails = {
	accountHolder: "Erika Mustermann",
	iban: "DE02 1203 0000 0000 2020 51",
	bic: "BYLADEM1001",
	bankName: "Musterbank",
};

/** `PaymentDetails.astro` as `bank.ts` sees it, before anything has loaded. */
function paymentBlock(company?: string) {
	const parts = new Map<string, any>();
	const root = {
		querySelector: (selector: string) => {
			if (!parts.has(selector)) {
				const row = { hidden: true };
				parts.set(selector, {
					textContent: "wird geladen …",
					hidden: true,
					value: "",
					dataset: { company },
					parentElement: { hidden: true },
					closest: () => row,
				});
			}
			return parts.get(selector);
		},
	};

	return {
		root: root as unknown as ParentNode,
		part: root.querySelector,
		/** What the customer reads. */
		text: (key: string) => root.querySelector(`[data-pay="${key}"]`).textContent,
		/** What the button next to it copies, or null when there is no button. */
		copy: (key: string) => {
			const button = root.querySelector(`[data-copy="${key}"]`);
			return button.parentElement.hidden ? null : button.value;
		},
	};
}

const ACCOUNT = ["holder", "iban", "bic", "bank"];

test("the payment block shows the account sent with the order", () => {
	const block = paymentBlock();
	showBankDetails(block.root, BANK);

	assert.deepEqual(ACCOUNT.map(block.text), [
		BANK.accountHolder,
		BANK.iban,
		BANK.bic,
		BANK.bankName,
	]);
	assert.equal(block.part("[data-bank-missing]").hidden, true);
});

test("without an account the customer is told not to transfer yet", () => {
	const block = paymentBlock("Muster GmbH");
	showBankDetails(block.root, null);

	assert.equal(block.part("[data-bank-missing]").hidden, false);
	assert.deepEqual(ACCOUNT.map(block.text), ["—", "—", "—", "—"], "nothing may look like it is still loading");
	assert.deepEqual(["holder", "iban", "bic"].map(block.copy), [null, null, null]);
	assert.equal(block.part("[data-bank-payee]").hidden, true);
});

test("a later lookup that succeeds withdraws the warning", () => {
	const block = paymentBlock();
	showBankDetails(block.root, null);
	showBankDetails(block.root, BANK);

	assert.equal(block.part("[data-bank-missing]").hidden, true);
	assert.equal(block.text("iban"), BANK.iban);
});

test("the payee is explained only when it is not the company", () => {
	const other = paymentBlock("Muster GmbH");
	showBankDetails(other.root, BANK);
	assert.equal(other.part("[data-bank-payee]").hidden, false);
	assert.match(other.part("[data-bank-payee]").textContent, /nicht auf Muster GmbH/);

	const same = paymentBlock("Muster GmbH");
	showBankDetails(same.root, { ...BANK, accountHolder: " muster gmbh " });
	assert.equal(same.part("[data-bank-payee]").hidden, true);
	assert.equal(same.part("[data-bank-payee]").textContent, "");

	const unknownCompany = paymentBlock(undefined);
	showBankDetails(unknownCompany.root, BANK);
	assert.equal(unknownCompany.part("[data-bank-payee]").hidden, true);
});

test("copied values are what a banking app accepts", () => {
	const block = paymentBlock();
	showBankDetails(block.root, BANK);
	showAmountAndReference(block.root, { total: 1234.5, currency: "eur", reference: "PE-QK3M7P" });

	assert.equal(block.copy("holder"), "Erika Mustermann");
	assert.equal(block.copy("iban"), "DE02120300000000202051");
	assert.equal(block.copy("bic"), "BYLADEM1001");
	assert.match(block.text("amount"), /^1\.234,50\s€$/);
	assert.equal(block.copy("amount"), "1234,50");
	assert.equal(block.copy("reference"), "PE-QK3M7P");
});

test("the copied amount is the one shown, also when a discount leaves half a cent", () => {
	const block = paymentBlock();
	showAmountAndReference(block.root, { total: 139.035, currency: "eur", reference: null });

	assert.match(block.text("amount"), /^139,04\s€$/);
	assert.equal(block.copy("amount"), "139,04");
});

test("without a reference the customer is told not to transfer yet", () => {
	const block = paymentBlock();
	showAmountAndReference(block.root, { total: 10, currency: "eur", reference: null });

	assert.equal(block.text("reference"), "—");
	assert.equal(block.copy("reference"), null);
	assert.equal(block.part("[data-reference-missing]").hidden, false);
});

test("the customer reads until when to pay, in German time", (t) => {
	t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-01-01T08:00:00Z") });
	const block = paymentBlock();

	showDeadline(block.root, "2026-12-31T09:00:00.000Z");
	assert.equal(block.text("deadline"), "7. Januar 2027");
	assert.equal(block.part('[data-pay="deadline"]').closest().hidden, false);

	// Already the next day in Germany.
	showDeadline(block.root, "2026-12-31T23:30:00.000Z");
	assert.equal(block.text("deadline"), "8. Januar 2027");
});

test("a day that is over is not shown any more", (t) => {
	t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-01-07T22:00:00Z") });
	const block = paymentBlock();
	const row = block.part('[data-pay="deadline"]').closest();

	showDeadline(block.root, "2026-12-31T09:00:00.000Z");
	assert.equal(row.hidden, false, "the last day is not over yet");

	t.mock.timers.setTime(Date.parse("2027-01-09T09:00:00Z"));
	showDeadline(block.root, "2026-12-31T09:00:00.000Z");
	assert.equal(row.hidden, true);
});

test("reporting a transfer replaces the button with the date", async () => {
	const block = paymentBlock();
	showTransferReport(block.root, null, async () => "2026-12-30T12:00:00.000Z");
	assert.equal(block.part("[data-report-offer]").hidden, false);

	await block.part("[data-report-button]").onclick();

	assert.equal(block.part("[data-report-offer]").hidden, true);
	assert.match(block.part("[data-report-note]").textContent, /gemeldet am 30\. Dezember 2026/);
	assert.doesNotMatch(block.part("[data-pay-heading]").textContent, /Jetzt/);
});

test("a report made earlier is shown straight away", () => {
	const block = paymentBlock();
	showTransferReport(block.root, "2026-12-30T12:00:00.000Z", () => assert.fail("nothing to send"));

	assert.equal(block.part("[data-report-offer]").hidden, true);
	assert.match(block.part("[data-report-note]").textContent, /gemeldet am/);
});

test("a report that fails says so and can be repeated", async () => {
	const block = paymentBlock();
	let attempts = 0;
	showTransferReport(block.root, null, async () => {
		if (++attempts === 1) throw new Error("offline");
		return "2026-12-30T12:00:00.000Z";
	});
	const button = block.part("[data-report-button]");

	await button.onclick();
	assert.equal(block.part("[data-report-offer]").hidden, false);
	assert.match(block.part("[data-report-note]").textContent, /nicht gesendet/);

	await button.onclick();
	assert.equal(block.part("[data-report-offer]").hidden, true);
});

test("an impatient second click sends nothing", async () => {
	const block = paymentBlock();
	let attempts = 0;
	showTransferReport(block.root, null, async () => {
		attempts++;
		return "2026-12-30T12:00:00.000Z";
	});
	const button = block.part("[data-report-button]");

	await Promise.all([button.onclick(), button.onclick()]);
	assert.equal(attempts, 1);
});

/** Every file below `dir`, as absolute paths. */
function filesIn(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		return entry.isDirectory() ? filesIn(path) : [path];
	});
}

test("nothing in the storefront reads the bank settings", () => {
	const sources = [
		join(STOREFRONT, "astro.config.mjs"),
		...filesIn(join(STOREFRONT, "src")).filter((file) => !file.endsWith(".test.ts")),
	];
	const reading = sources.filter((file) =>
		/\bPUBLIC_BANK_[A-Z]/.test(readFileSync(file, "utf8")),
	);

	assert.deepEqual(reading, []);
});

test("no file in the build contains an account number", { skip }, () => {
	const found = filesIn(DIST)
		.filter((file) => /\.(html|js|css|json|xml|txt|svg)$/.test(file))
		.filter((file) =>
			/\b[A-Z]{2}\d{2}[\sA-Z0-9]{12,32}\b/.test(readFileSync(file, "utf8")),
		);

	assert.deepEqual(found, []);
});
