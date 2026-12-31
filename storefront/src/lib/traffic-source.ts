/**
 * What Google Analytics is told about how a visitor arrived.
 *
 * The rule behind both functions: enough to name the source, never an address
 * that could identify a person or an order. Everything is dropped except what
 * is listed here, and `/datenschutz/` describes exactly that — change the two
 * together.
 *
 * Free of Astro and Vite imports so `node --test` can run it; `analytics.ts` is
 * the only caller.
 */

/**
 * The labels a link can carry to say where it was placed. Click ids such as
 * `gclid` are left out on purpose: they are unique to one visitor.
 */
const CAMPAIGN_LABELS = [
	"utm_source",
	"utm_medium",
	"utm_campaign",
	"utm_term",
	"utm_content",
	"utm_id",
];

/** The page address without query string and fragment, except campaign labels. */
export function measuredLocation(href: string): string {
	const { origin, pathname, searchParams } = new URL(href);

	const labels = new URLSearchParams();
	for (const name of CAMPAIGN_LABELS) {
		const value = searchParams.get(name);
		if (value) labels.set(name, value);
	}

	const query = labels.toString();
	return `${origin}${pathname}${query ? `?${query}` : ""}`;
}

/**
 * The website a visitor came from, reduced to its host: `https://www.google.com/`.
 *
 * Empty for our own pages. They are not a source, and the previous page can be
 * an order page with the order id in its address.
 */
export function measuredReferrer(referrer: string, ownHost: string): string {
	let url: URL;
	try {
		url = new URL(referrer);
	} catch {
		return ""; // no referrer: typed in, bookmarked or withheld by the browser
	}

	const { protocol, hostname } = url;
	if (!hostname || hostname === ownHost || hostname.endsWith(`.${ownHost}`)) return "";
	return `${protocol}//${hostname}/`;
}
