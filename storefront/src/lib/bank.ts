/**
 * How the order pages present the Banküberweisung.
 *
 * The account itself is not part of the storefront: the backend sends it along
 * with an order, and this module only shows it. Nothing under `storefront/` may
 * read the `PUBLIC_BANK_*` settings, because whatever a static build reads ends
 * up in a page anyone can open. `bank.test.ts` holds that line.
 */

// Explicit extension: this module is loaded directly by `node --test`, which
// does not resolve extensionless specifiers. Same reason as in `links.ts`.
import { referenceForDisplayId } from "./bank-reference.ts";

/** What the backend sends with an order. See `lib/order-email/config.ts` there. */
export interface BankDetails {
	accountHolder: string;
	iban: string;
	bic: string;
	bankName: string;
}

const FIELDS: Array<[selector: string, key: keyof BankDetails]> = [
	["[data-bank-holder]", "accountHolder"],
	["[data-bank-iban]", "iban"],
	["[data-bank-bic]", "bic"],
	["[data-bank-name]", "bankName"],
];

/**
 * Fill the payment block of an order page.
 *
 * `null` means there is no account to show, because none is configured or the
 * request failed. The block then says so and asks the customer not to transfer
 * yet: empty fields on their own would look like a page that is still loading.
 */
export function showBankDetails(root: ParentNode, bank: BankDetails | null): void {
	for (const [selector, key] of FIELDS) {
		const field = root.querySelector<HTMLElement>(selector);
		if (field) field.textContent = bank ? bank[key] : "—";
	}

	const missing = root.querySelector<HTMLElement>("[data-bank-missing]");
	if (missing) missing.hidden = Boolean(bank);

	const payee = root.querySelector<HTMLElement>("[data-bank-payee]");
	if (payee) {
		const holder = bank?.accountHolder;
		const company = payee.dataset.company;
		const differs = holder && company && payeeDiffersFromCompany(holder, company);
		payee.textContent = differs ? payeeExplanation(company) : "";
		payee.hidden = !differs;
	}
}

/**
 * Whether the payee is someone other than the company named in the Impressum.
 *
 * A customer asked to transfer to a name that appears nowhere else on the site
 * reads it as a scam, and their second instinct — retyping the recipient as the
 * company name — gets the transfer rejected by their bank. Both are avoidable
 * by saying who the payee is, so the pages say it.
 *
 * Derived rather than configured, and therefore **self-retiring**: the day the
 * account holder becomes the company, this returns false and the explanation
 * disappears from both pages at once. Nothing has to remember to remove it.
 */
export function payeeDiffersFromCompany(
	accountHolder: string,
	companyName: string,
): boolean {
	const normalise = (value: string) => value.trim().toLowerCase();
	return normalise(accountHolder) !== normalise(companyName);
}

/**
 * The explanation itself, here rather than in each page so the confirmation and
 * the order lookup cannot drift apart.
 *
 * It states only what is true today. The move to a business account is the
 * owner's stated intention (2026-08-15, docs/go-live-checklist.md §1) and is
 * written as an intention — no date, because none exists. It deliberately does
 * not say the account "wird eröffnet": that wording was removed from this page
 * on 2026-08-01 as a business status nothing supported, and it is still not
 * this module's to assert.
 */
export function payeeExplanation(companyName: string): string {
	return (
		`Der Empfänger lautet nicht auf ${companyName}, sondern auf den ` +
		"vertretungsberechtigten Gesellschafter persönlich. Bitte überweisen Sie " +
		"exakt an den oben genannten Namen — tragen Sie nicht die Firmierung ein, " +
		"da Ihre Bank die Überweisung sonst zurückweisen kann. Die Umstellung auf " +
		"ein Geschäftskonto ist vorgesehen; bis dahin gilt diese Bankverbindung."
	);
}

/**
 * Payment reference the customer types into their banking app.
 *
 * The backend writes `metadata.bank_reference` from an `order.placed`
 * subscriber, which is asynchronous — the confirmation page frequently renders
 * first. This used to fall back to `PE-<zero-padded display_id>`, a format the
 * backend never produces, so a customer who arrived before the subscriber ran
 * was shown a reference that matched no order and transferred money against it.
 *
 * The reference is instead derived from the order number with the same
 * definition the backend uses, so the stored value and this one always agree and
 * there is nothing to wait for. Returns null when no reference can be derived —
 * the page must then say so rather than invent one.
 */
export function paymentReference(order: {
	display_id?: number | string | null;
	metadata?: Record<string, unknown> | null;
}): string | null {
	const stored = order.metadata?.bank_reference;
	if (typeof stored === "string" && stored) return stored;
	return referenceForDisplayId(order.display_id);
}
