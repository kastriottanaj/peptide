/**
 * The order pages show an account that only the backend knows. Two rules are
 * pinned here:
 *
 * 1. The storefront never contains the account. A static page is readable by
 *    anyone, whether or not they have an order.
 * 2. A customer never faces payment fields without an account and without being
 *    told not to transfer yet.
 *
 * The built-output check is skipped without `dist/`, since `npm test` must not
 * require a build.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { showBankDetails, type BankDetails } from "./bank.ts";

const STOREFRONT = fileURLToPath(new URL("../../", import.meta.url));
const DIST = join(STOREFRONT, "dist");
const skip = existsSync(DIST) ? false : "no dist/ — run `npm run build` first";

const BANK: BankDetails = {
	accountHolder: "Erika Mustermann",
	iban: "DE02 1203 0000 0000 2020 51",
	bic: "BYLADEM1001",
	bankName: "Musterbank",
};

/** The payment block as `showBankDetails` sees it, before anything has loaded. */
function paymentBlock(company?: string) {
	const part = () => ({
		textContent: "wird geladen …",
		hidden: true,
		dataset: {} as Record<string, string | undefined>,
	});
	const parts = {
		holder: part(),
		iban: part(),
		bic: part(),
		name: part(),
		missing: part(),
		payee: part(),
	};
	parts.payee.dataset.company = company;

	const root = {
		querySelector: (selector: string) =>
			parts[selector.replace(/^\[data-bank-|\]$/g, "") as keyof typeof parts] ?? null,
	} as unknown as ParentNode;

	return { root, parts };
}

const shown = ({ parts }: ReturnType<typeof paymentBlock>) =>
	[parts.holder, parts.iban, parts.bic, parts.name].map((part) => part.textContent);

test("the payment block shows the account sent with the order", () => {
	const block = paymentBlock();
	showBankDetails(block.root, BANK);

	assert.deepEqual(shown(block), [
		BANK.accountHolder,
		BANK.iban,
		BANK.bic,
		BANK.bankName,
	]);
	assert.equal(block.parts.missing.hidden, true);
});

test("without an account the customer is told not to transfer yet", () => {
	const block = paymentBlock("Muster GmbH");
	showBankDetails(block.root, null);

	assert.equal(block.parts.missing.hidden, false);
	assert.deepEqual(shown(block), ["—", "—", "—", "—"], "nothing may look like it is still loading");
	assert.equal(block.parts.payee.hidden, true);
});

test("a later lookup that succeeds withdraws the warning", () => {
	const block = paymentBlock();
	showBankDetails(block.root, null);
	showBankDetails(block.root, BANK);

	assert.equal(block.parts.missing.hidden, true);
	assert.equal(block.parts.iban.textContent, BANK.iban);
});

test("the payee is explained only when it is not the company", () => {
	const other = paymentBlock("Muster GmbH");
	showBankDetails(other.root, BANK);
	assert.equal(other.parts.payee.hidden, false);
	assert.match(other.parts.payee.textContent, /nicht auf Muster GmbH/);

	const same = paymentBlock("Muster GmbH");
	showBankDetails(same.root, { ...BANK, accountHolder: " muster gmbh " });
	assert.equal(same.parts.payee.hidden, true);
	assert.equal(same.parts.payee.textContent, "");

	const unknownCompany = paymentBlock(undefined);
	showBankDetails(unknownCompany.root, BANK);
	assert.equal(unknownCompany.parts.payee.hidden, true);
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
