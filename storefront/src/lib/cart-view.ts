/**
 * Fills and operates `CartContents.astro`: in the panel, on the cart page and in the
 * checkout.
 *
 * Everything inside the root with `data-cart="total"` shows the total, so a page can
 * repeat a figure next to its button. `data-cart-state` marks what is only there while
 * the cart is `loading`, `empty` or `filled`.
 */
import { changeQuantity, lineName, refresh } from "./cart";
import { CART_UPDATED_EVENT, cartItemCount, latestCart, type Cart } from "./cart-state";
import { setText } from "./dom";
import {
	cartTotals,
	formatEur,
	formatPercent,
	MAX_QUANTITY,
	quantityDiscountRate,
	QUANTITY_DISCOUNT_TIERS,
} from "./pricing";
import { productImageAlt } from "./product-image-alt";

type Line = NonNullable<Cart["items"]>[number];
type Write = <T>(work: () => Promise<T>) => Promise<T>;

/**
 * Show the cart in `root` from now on, and whatever becomes of it. Returns a function
 * that reads it from the server.
 *
 * `write` runs every change, for a page that has to know when one is on its way.
 */
export function cartView(
	root: HTMLElement,
	write: Write = (work) => work(),
): () => Promise<Cart | null> {
	let cart: Cart | null = null;
	/** Quantities asked for that the server has not confirmed, by line. */
	const wanted = new Map<string, number>();
	let sending = false;

	const all = (selector: string) => root.querySelectorAll<HTMLElement>(selector);

	const paint = () => {
		// Medusa returns the lines in another order after a change.
		const items = [...(cart?.items ?? [])].sort((a, b) =>
			String(a.created_at).localeCompare(String(b.created_at)),
		);
		const state = items.length > 0 ? "filled" : "empty";
		const focused = [...all("[data-cart-lines]")].find((list) =>
			list.contains(document.activeElement),
		);

		for (const part of all("[data-cart-state]")) part.hidden = part.dataset.cartState !== state;
		for (const list of all("[data-cart-lines]")) paintLines(list, items);
		if (cart) paintTotals(cart);

		// The button that removed a line is gone with it.
		if (focused && !focused.contains(document.activeElement)) {
			const next = items.length > 0 ? focused : all('[data-cart-state="empty"]')[0];
			next?.focus();
		}
	};

	/** Rows are kept and only their text changes, so that the focus stays where it is. */
	const paintLines = (list: HTMLElement, items: Line[]) => {
		const gone = new Map(
			[...list.children].map((row) => [(row as HTMLElement).dataset.id, row]),
		);
		for (const item of items) {
			const row = (gone.get(item.id) as HTMLElement | undefined) ?? list.appendChild(newRow(list, item));
			gone.delete(item.id);
			paintLine(row, item);
		}
		for (const row of gone.values()) row.remove();
	};

	const newRow = (list: HTMLElement, item: Line): HTMLElement => {
		const template = list.parentElement!.querySelector<HTMLTemplateElement>("[data-cart-line]")!;
		const row = template.content.firstElementChild!.cloneNode(true) as HTMLElement;
		const name = lineName(item);
		row.dataset.id = item.id;
		row.querySelector("[data-remove]")!.setAttribute("aria-label", `Entfernen: ${name}`);
		row.querySelector('[data-step="-1"]')!.setAttribute("aria-label", `Menge verringern: ${name}`);
		row.querySelector('[data-step="1"]')!.setAttribute("aria-label", `Menge erhöhen: ${name}`);
		const picture = row.querySelector("img")!;
		// Without a picture the frame stays empty.
		picture.alt = item.thumbnail ? productImageAlt({ title: item.product_title }) : "";
		if (item.thumbnail) picture.src = item.thumbnail;
		return row;
	};

	const paintLine = (row: HTMLElement, item: Line) => {
		const quantity = wanted.get(item.id) ?? item.quantity;
		const rate = quantityDiscountRate(quantity);
		const [firstTier, firstRate] = QUANTITY_DISCOUNT_TIERS.at(-1)!;

		const part = (name: string) => row.querySelector<HTMLElement>(`[data-line="${name}"]`)!;
		setText(part("title"), item.product_title ?? item.title ?? "");
		setText(part("size"), item.variant_title ?? "");
		setText(
			part("note"),
			rate > 0
				? `${formatPercent(rate)} Mengenrabatt`
				: `Ab ${firstTier} Stück ${formatPercent(firstRate)} Rabatt`,
		);
		part("note").toggleAttribute("data-discounted", rate > 0);
		setText(part("quantity"), String(quantity));
		setText(part("total"), formatEur(item.total ?? 0, cart?.currency_code));

		row
			.querySelector('[data-step="-1"]')!
			.setAttribute("aria-disabled", String(quantity <= 1));
		row
			.querySelector('[data-step="1"]')!
			.setAttribute("aria-disabled", String(quantity >= MAX_QUANTITY));
	};

	const paintTotals = (cart: Cart) => {
		const totals = cartTotals(cart);
		const eur = (amount: number) => formatEur(amount, cart.currency_code);
		const texts = {
			count: `${cartItemCount(cart)} Artikel`,
			subtotal: eur(totals.subtotal),
			discount: `− ${eur(totals.discount)}`,
			shipping: totals.shipping > 0 ? eur(totals.shipping) : "Kostenlos",
			total: eur(totals.total),
			"free-shipping":
				totals.untilFreeShipping > 0
					? `Noch ${eur(totals.untilFreeShipping)} bis zum kostenlosen Versand`
					: "Der Versand ist kostenlos",
		};
		for (const [name, text] of Object.entries(texts)) {
			for (const element of all(`[data-cart="${name}"]`)) setText(element, text);
		}
		for (const row of all("[data-cart-discount]")) row.hidden = totals.discount <= 0;
		for (const bar of root.querySelectorAll("progress")) bar.value = Math.min(totals.goods, bar.max);
	};

	/** Send what was asked for, one change after the other. */
	const send = async (status: HTMLElement) => {
		if (sending) return;
		sending = true;
		root.toggleAttribute("data-cart-busy", true);

		while (wanted.size > 0) {
			const [[id, quantity]] = wanted;
			const line = cart?.items?.find((item) => item.id === id);
			let problem = "";
			try {
				if (line) problem = await write(() => changeQuantity(line, quantity));
			} catch (error) {
				console.error(error);
				problem = "Der Warenkorb konnte nicht geändert werden. Bitte erneut versuchen.";
				// The cart may have been changed or ordered in another tab.
				await refresh().catch(() => null);
			}
			if (problem) status.textContent = problem;
			// Anything else has been asked for in the meantime, and is sent next.
			if (problem || !line || wanted.get(id) === quantity) wanted.delete(id);
			paint();
		}

		sending = false;
		root.toggleAttribute("data-cart-busy", false);
	};

	root.addEventListener("click", (event) => {
		const button = (event.target as Element).closest<HTMLElement>("[data-step], [data-remove]");
		const row = button?.closest<HTMLElement>("[data-id]");
		if (!button || !row || button.getAttribute("aria-disabled") === "true") return;

		const id = row.dataset.id!;
		const shown = wanted.get(id) ?? cart?.items?.find((item) => item.id === id)?.quantity ?? 0;
		if (shown < 1) return;
		wanted.set(id, "remove" in button.dataset ? 0 : shown + Number(button.dataset.step));

		const status = row
			.closest("[data-cart-contents]")!
			.querySelector<HTMLElement>("[data-cart-status]")!;
		status.textContent = "";
		paint();
		send(status);
	});

	const show = (next: Cart | null) => {
		cart = next;
		paint();
	};
	window.addEventListener(CART_UPDATED_EVENT, (event) => show((event as CustomEvent).detail));
	const known = latestCart();
	if (known !== undefined) show(known);

	return () =>
		refresh().catch((error) => {
			console.error(error);
			for (const text of all('[data-cart-state="loading"]')) {
				text.textContent = "Der Warenkorb konnte nicht geladen werden. Bitte Seite neu laden.";
			}
			return null;
		});
}
