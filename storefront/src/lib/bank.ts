/**
 * How the order pages present the Banküberweisung: what fills
 * `PaymentDetails.astro` and `TransferReport.astro`.
 *
 * The account itself is not part of the storefront: the backend sends it along
 * with an order, and this module only shows it. Nothing under `storefront/` may
 * read the `PUBLIC_BANK_*` settings, because whatever a static build reads ends
 * up in a page anyone can open. `bank.test.ts` holds that line.
 */

// Explicit extension: this module is loaded directly by `node --test`, which
// does not resolve extensionless specifiers. Same reason as in `links.ts`.
import { referenceForDisplayId } from "./bank-reference.ts";
import { formatDate } from "./order-status.ts";
import { asShown, formatEur, PAYMENT_TERM_DAYS } from "./pricing.ts";

/** What the backend sends with an order. See `lib/order-email/config.ts` there. */
export interface BankDetails {
	accountHolder: string;
	iban: string;
	bic: string;
	bankName: string;
}

/**
 * Show one detail, and offer to copy it when there is one.
 *
 * `copy` is what a banking app expects where that differs from what reads well.
 */
function showDetail(
	root: ParentNode,
	key: string,
	text: string | null,
	copy: string | null = text,
): void {
	const field = root.querySelector<HTMLElement>(`[data-pay="${key}"]`);
	if (field) field.textContent = text ?? "—";

	const button = root.querySelector<HTMLButtonElement>(`[data-copy="${key}"]`);
	if (button) {
		button.value = copy ?? "";
		button.parentElement!.hidden = !copy;
	}
}

/**
 * Fill in the account.
 *
 * `null` means there is no account to show, because none is configured or the
 * request failed. The block then says so and asks the customer not to transfer
 * yet: empty fields on their own would look like a page that is still loading.
 */
export function showBankDetails(root: ParentNode, bank: BankDetails | null): void {
	const { accountHolder = null, iban = null, bic = null, bankName = null } = bank ?? {};
	showDetail(root, "holder", accountHolder);
	showDetail(root, "iban", iban, iban && iban.replace(/\s/g, ""));
	showDetail(root, "bic", bic);
	showDetail(root, "bank", bankName);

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
 * Fill in the amount and the reference.
 *
 * A missing reference is surfaced, never substituted: a plausible but wrong
 * Verwendungszweck sends the customer's money somewhere we cannot reconcile it.
 */
export function showAmountAndReference(
	root: ParentNode,
	{ total, currency, reference }: { total: number; currency: string; reference: string | null },
): void {
	showDetail(
		root,
		"amount",
		formatEur(total, currency),
		asShown(total).toFixed(2).replace(".", ","),
	);
	showDetail(root, "reference", reference);

	const missing = root.querySelector<HTMLElement>("[data-reference-missing]");
	if (missing) missing.hidden = reference !== null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Fill in until when to pay.
 *
 * Left out once that day is over: the order can still be paid until the shop
 * cancels it, and a date in the past would read as if it could not.
 */
export function showDeadline(root: ParentNode, orderedAt: string | Date): void {
	const deadline = new Date(new Date(orderedAt).getTime() + PAYMENT_TERM_DAYS * DAY_MS);
	const field = root.querySelector<HTMLElement>('[data-pay="deadline"]')!;
	field.textContent = formatDate(deadline);
	field.closest("div")!.hidden = Date.now() > deadline.getTime() + DAY_MS;
}

/**
 * Offer "Ich habe überwiesen", or say when the customer already reported it.
 *
 * `report` sends the report and resolves to its date. The payment details stay
 * either way: reporting a transfer is not a payment, and a customer who clicked
 * too early still needs them.
 */
export function showTransferReport(
	root: ParentNode,
	reportedAt: string | null,
	report: () => Promise<string>,
): void {
	const heading = root.querySelector<HTMLElement>("[data-pay-heading]");
	const offer = root.querySelector<HTMLElement>("[data-report-offer]")!;
	const button = root.querySelector<HTMLButtonElement>("[data-report-button]")!;
	const note = root.querySelector<HTMLElement>("[data-report-note]")!;

	const show = (date: string | null) => {
		if (heading) heading.textContent = date ? "Angaben zur Überweisung" : "Jetzt überweisen";
		offer.hidden = date !== null;
		note.textContent = date ? `Überweisung gemeldet am ${formatDate(date)}. Vielen Dank.` : "";
	};
	show(reportedAt);

	let sending = false;

	// Assigned, not added: a page that fills the block again replaces the order
	// this button reports for.
	button.onclick = async () => {
		if (sending) return;
		sending = true;
		note.textContent = "Wird gesendet …";

		try {
			show(await report());
		} catch {
			note.textContent =
				"Die Meldung konnte nicht gesendet werden. Bitte versuchen Sie es erneut. " +
				"Ihre Überweisung ist davon nicht betroffen.";
		}
		sending = false;
	};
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
