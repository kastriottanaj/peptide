# Checkout & Payment

How an order gets from the product page to money in the bank, what is
implemented, and what still blocks going live.

Design rationale and the mapping from the `peptide` project lives in
[`specs/2026-07-26-checkout-workflow.md`](specs/2026-07-26-checkout-workflow.md), the
design of the pages in
[`specs/2026-12-31-purchase-journey.md`](specs/2026-12-31-purchase-journey.md).
This file is the operational picture.

---

## Ordering is PAUSED (2026-12-30)

**The shop takes no new orders**, by owner decision, until the business bank
account is in place. `ORDERS_ENABLED=false` in `/srv/peptides/.env`, so
add-to-cart, the checkout form, the `add_to_cart` WebMCP tool and
`POST /store/carts/:id/complete` are all off. The catalog and prices stay
public.

Orders placed between 2026-08-15 and the pause are not affected: `/bestellung/`
and `/bestellung/suchen/` still show their payment details.

Reopening is one value on the server, and only with the owner's explicit
go-ahead: configure the new account (below), set `ORDERS_ENABLED=true`, then
deploy. The backend reads the value at runtime and `deploy.sh` derives the
storefront's `PUBLIC_ORDERS_ENABLED` from it, so the two cannot disagree. A
restart alone is not enough — the storefront is static. Never change one app
without the other. Design:
[specs/2026-07-30-orders-closed.md](specs/2026-07-30-orders-closed.md).

## Bank details — interim account configured 2026-08-15

Payment is **Banküberweisung (direct bank transfer)**: the customer places the
order, sees our account details plus a payment reference, and transfers the
money themselves. There is no card processor and no crypto.

The configured account is an **interim personal Wise account with a Belgian
IBAN**, not the business account. It is a stopgap, and swapping it for the
business account later is a `.env` change plus a redeploy. Wise is named as the
recipient of the payment data in `datenschutz.astro`; go-live-checklist §1
tracks what is still owed.

**The payee does not match the Impressum, and that is a known, accepted state**
(owner's decision, 2026-08-15). The Impressum names a Virginia LLC; the account
is held by a private individual. It will be reconciled when the business bank
account is opened.

Two things follow for anyone touching this:

- **Do not set `PUBLIC_BANK_ACCOUNT_HOLDER` to the company name** to make the
  two agree. The holder must be the name the account is actually held under, or
  the transfer is rejected by the bank — a mismatch a customer can see beats one
  their payment silently fails on.
- **It is explained, not hidden.** `payeeDiffersFromCompany()` compares the
  holder against `COMPANY.name`, and when they differ `/bestellung/` and
  `/bestellung/suchen/` print `payeeExplanation()`: who the payee is, and a
  warning not to retype the company name into the transfer. Because the check is
  derived rather than configured, the explanation **retires itself** the day the
  holder becomes the business account.

The four values live in `/srv/peptides/.env` on the server and
`backend/apps/backend/.env` locally:

```dotenv
PUBLIC_BANK_ACCOUNT_HOLDER=   # exactly as registered with the bank
PUBLIC_BANK_IBAN=
PUBLIC_BANK_BIC=
PUBLIC_BANK_NAME=
```

No code change is needed. The backend reads the values and sends them with an
order: `GET /store/orders/:id/bank-details` for the confirmation page,
`POST /store/order-lookup` for the lookup page, and the confirmation email. While
one of the four is missing it sends no account at all, and both pages ask the
customer not to transfer yet.

A change takes effect when the backend restarts, which every deploy does. The
storefront build must not read the values, despite their `PUBLIC_` prefix: only a
customer with an order needs them. `src/lib/bank.test.ts` checks both the source
and the built pages for that.

Both `.env` files are git-ignored. The IBAN must never be committed.

**Verify after changing them:** place a test order and confirm the confirmation
page shows the real holder, IBAN, BIC and bank, with no orange warning, and that
the amount matches the order total exactly.

---

## Customer journey

| Step | URL | What happens |
|---|---|---|
| 1. Choose | `/produkte/<handle>` | Pack size, quantity with the discount it earns, total, add to cart |
| 2. Cart | panel from the right, on every page | Opens after adding and from the cart icon: quantities, totals with shipping. `/warenkorb` shows the same as a page |
| 3. Checkout | `/kasse` | Contact, address, optional discount code, shipping, note, mandatory confirmations. The cart stands beside them and can still be changed |
| 4. Pay | `/bestellung?id=…` | The order is placed. Bank details, amount and **payment reference**, each with a copy button, beside the order |
| 5. Transfer | customer's bank | Customer transfers, quoting the reference |
| 6. Thanks | the same page | After "Ich habe überwiesen", which is optional: the order at a glance, the bank details folded away |
| — Lost the page? | `/bestellung/suchen` | Order number + email returns the same details and the order status |
| 7. Reconcile | Medusa admin `/app` | Staff match the incoming transfer and **capture the payment** |
| 8. Ship | Medusa admin `/app` | Staff fulfill the items, then **mark the parcel as shipped** |

Steps 7 and 8 are manual and deliberate — same as the source project. Nothing
ships before the money arrives.

## What the owner does, and what the customer is told

Every email hangs on something that is done anyway. Design and reasoning:
[specs/2026-12-30-order-steps.md](specs/2026-12-30-order-steps.md).

| Event | Email to | Says | Switch |
|---|---|---|---|
| Order placed | customer | Items, totals, bank details, payment reference | `ORDER_EMAIL_ENABLED` |
| Order placed | owner | Order number, total, reference, link to the admin | `ORDER_ALERT_EMAIL` |
| "Ich habe überwiesen" clicked | owner | The same, and that this is not a payment yet | `ORDER_ALERT_EMAIL` |
| "Capture payment" clicked | customer | The money has arrived | `ORDER_EMAIL_ENABLED` |
| "Mark as shipped" saved | customer | What is in the parcel, and its tracking data | `ORDER_EMAIL_ENABLED` |

- **Capturing a payment emails the customer.** The admin offers no way to
  capture silently, so capture only what has reached the bank account. Capturing
  a part of the amount sends nothing.
- **The shipping email belongs to "Mark as shipped".** "Create fulfillment" sends
  nothing, and neither does "Mark as delivered" on its own. With "Send
  notification" switched off in the shipping form, nothing is sent either. Enter
  the tracking number in that form: the email goes out once, when it is saved.
- **"Ich habe überwiesen" changes nothing but a note on the order**,
  `transfer_reported_at` in its metadata. The payment stays open until it is
  captured.
- **Both order pages follow the admin.** Once the payment is captured they stop
  showing the bank details and show the payment and shipping status instead.
- **A failed email is not repeated.** The backend log says which one and why:
  look for `not sent`. A sent one leaves its time in the metadata:
  `confirmation_email_sent_at` and `payment_email_sent_at` on the order,
  `shipping_email_sent_at` on the fulfillment.

`ORDER_ALERT_EMAIL` is one address; unset means no alerts. An alert carries no
customer data, only the order number, the amount and the reference. The same
address hears when a [backup fails](deploy.md#backups). All emails
use the `INBOX_SMTP_*` mailbox, so nothing is sent while `INBOX_SMTP_ENABLED` is
off. A changed setting takes effect with the next deploy, which restarts the
backend.

## How it is built

The storefront is static, so the cart lives entirely in the browser: the cart id
sits in `localStorage` and every mutation goes straight to Medusa, which stays
authoritative for prices and totals. No framework runtime — the interactive
pieces are plain `<script>` islands.

**Storefront**

| File | Role |
|---|---|
| `src/lib/cart.ts` | Cart + checkout calls; dispatches `cart:updated` |
| `src/lib/cart-state.ts` | What of it needs no Medusa client, which every page loads |
| `src/lib/cart-view.ts` | Fills and operates `CartContents.astro`, wherever it stands |
| `src/lib/pricing.ts` | Discount tiers, shipping thresholds and cart totals, **display only** |
| `src/lib/variant-availability.ts` | How many of a size can be ordered, and what a customer reads who wants more |
| `src/lib/bank.ts` | Shows the bank details sent with an order; payment-reference fallback; reports a transfer |
| `src/lib/order-status.ts` | Payment and shipping status in German; tracking links |
| `src/components/AddToCart.astro` | The purchase box: pack size, quantity, total, add button |
| `src/components/CartContents.astro` | Lines, free-shipping progress and totals: in the panel, on the cart page, in the checkout |
| `src/components/CartDrawer.astro` | The panel. Part of `BaseLayout.astro` while ordering is open |
| `src/components/CartPlaceholder.astro` | What stands there while the cart is loading or empty |
| `src/components/PaymentDetails.astro` | Payment details with copy buttons, for both order pages |
| `src/components/TransferReport.astro` | "Ich habe überwiesen", for both order pages |
| `src/components/OrderStatus.astro` | Payment and shipping status, for both order pages |
| `src/pages/warenkorb.astro` | Cart page |
| `src/pages/kasse.astro` | Single-page checkout |
| `src/pages/bestellung.astro` | The steps after ordering: pay, thanks, status |
| `src/pages/bestellung/suchen.astro` | Order lookup |

**Backend**

| File | Role |
|---|---|
| `src/subscribers/order-bank-reference.ts` | Assigns the `PE-` reference on `order.placed` |
| `src/api/store/orders/[id]/bank-details/route.ts` | Bank details for one order, and when its transfer was reported |
| `src/api/store/order-lookup/route.ts` | Order, status and bank details by order number + email |
| `src/api/store/order-lookup/transfer-report/route.ts` | Records "Ich habe überwiesen" |
| `src/lib/rate-limit.ts` | Lets one client use these two 20 times in ten minutes |
| `src/subscribers/order-confirmation-email.ts` | Confirmation to the customer |
| `src/subscribers/payment-received-email.ts` | "Payment received" to the customer |
| `src/subscribers/shipping-email.ts` | One email per parcel to the customer |
| `src/subscribers/order-alert.ts` | Alerts to the owner |
| `src/lib/order-email/` | The texts, the settings and the sending of all of them |
| `src/scripts/seed-commerce-rules.ts` | Creates the quantity-discount promotions |
| `src/scripts/seed-shipping.ts` | Shipping zones, rates and the free-shipping promotion |
| `src/scripts/set-delivery-countries.ts` | The countries the shop delivers to |
| `src/scripts/set-stock.ts` | Enters the first stock count |

Order completion runs: save address → attach shipping method → open a payment
session on `pp_system_default` (the manual provider that represents bank
transfer) → complete the cart. The cart id is only cleared once Medusa confirms
the order, so a mid-way failure leaves the customer's cart intact.

## Business rules

Carried over from peptidebestellung.de.

**Quantity discount** — applied per line, by that line's quantity:

| Units | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10+ |
|---|---|---|---|---|---|---|---|---|
| Discount | 3% | 5% | 7% | 8% | 10% | 12% | 13% | 15% |

Implemented as automatic Medusa promotions `MENGE3` … `MENGE10`, each bounded on
both sides so a 5-unit cart gets 7% only, never 3%+5%+7% stacked. Recreate them
with:

```bash
cd backend/apps/backend
npx medusa exec ./src/scripts/seed-commerce-rules.ts
```

**Businesses only** — the checkout refuses an order without a company or
institution name and without the business confirmation. An order in the admin shows
the name under "Customer" and the time of the confirmation under "Metadata", as
`business_confirmed_at`. Background:
[specs/2026-08-15-b2b-only.md](specs/2026-08-15-b2b-only.md).

**Notes** — what a customer adds to an order is under "Metadata" as well, as
`order_note`, and the VAT id as `vat_id`. The admin shows metadata only after a
click, so the alert for a new order says that there is a note.

**Payment reference** — `PE-XXXXXX`, six characters from
`ABCDEFGHJKMNPQRSTUVWXYZ23456789`. `I`, `L`, `O`, `0` and `1` are deliberately
absent: the customer types this into their banking app by hand and those are the
characters people get wrong.

It is derived bijectively from the order's `display_id`, so two orders can never
collide, and consecutive orders produce unrelated-looking codes rather than
advertising order volume.

**Payment term** — 7 days from the order (2026-12-31, owner decision). The order
page, the order lookup and the confirmation email show the last day as a date,
always in German time. The two pages stop showing it once it has passed.
`PAYMENT_TERM_DAYS` exists in the storefront (`lib/pricing.ts`) and in the backend
(`lib/order-email/render.ts`), and a test compares the two. Nothing cancels an
unpaid order by itself: that is done in the admin.

**Delivery** — to Germany only for now (2026-12-31, owner decision). The countries
of the Medusa region decide it: the checkout lists them, and Medusa refuses an
address in any other. `set-delivery-countries.ts` sets them and names the pages that
say the same in fixed text. How to run it is in
[deploy.md](deploy.md#delivery-countries).

**Shipping** — €10, free from €100 merchandise value **after** discount.

The free-shipping threshold is a separate automatic promotion (`VERSANDFREI100`)
targeting shipping methods, because free-over-threshold cannot be expressed as a
shipping-option price. A second zone with €20 for the rest of Europe exists, and no
customer can reach it while the shop delivers to Germany only. Configure with:

```bash
cd backend/apps/backend
npx medusa exec ./src/scripts/seed-shipping.ts
```

The threshold rule uses `item_total` (merchandise after discount). Not
`subtotal` — on a cart that includes shipping, so a €99.80 order would clear a
€100 threshold on the strength of its own €10 shipping fee and then zero it out.

**Stock** — once a size is counted, Medusa sells only what is there. An order takes
its goods when it is placed, before the money arrives, and keeps them until it is
cancelled. So cancel an order that is never paid. A customer who asks for more than
there is reads how many are left, on the product page, in the cart and at the
checkout. How the amounts are entered is in [deploy.md](deploy.md#stock).

## Known gaps before go-live

1. **The account is an interim personal one** — see above. Not a blocker for
   taking a payment; it is one for looking like a business that can be paid.
2. **Nobody has checked where the order emails land.** SPF, DKIM and DMARC are
   published (checked 2026-12-30), but a bank-transfer instruction is still
   exactly the shape of message a filter distrusts. Place a test order with an
   address at each of the large providers and look in the spam folder.
3. **Legal pages need real company data.** `/impressum`, `/datenschutz`, `/agb`
   and `/widerruf` exist and are linked from the mandatory consent checkbox, but
   render company details as visible placeholders and stay `noindex` until
   finalised. See [go-live-checklist.md](go-live-checklist.md).
4. **The stock is not counted yet**, so the shop would sell without limit. No
   product states a purity until one is confirmed.
5. **`pricing.ts` can drift from Medusa.** The tiers and thresholds exist in both
   the storefront (for display) and the backend (for what is charged). Change one,
   change the other.

## Verifying the flow

Backend must be running on :9000.

```bash
cd storefront && npm run typecheck && npm run build
cd ../backend && npm run lint && npm run build
```

Manually, against a running dev server:

- Add 2 units → no discount. Add a 3rd → the line shows „3 % Mengenrabatt" **and**
  its price drops by 3%. The hint and the price must agree, and so must the purchase
  box and the cart.
- Subtotal on cart, checkout and confirmation must be merchandise only; shipping
  is a separate line. (Medusa's `subtotal` on an order *includes* shipping —
  use `item_subtotal`.)
- A cart is quoted €10. A cart whose merchandise after discount is €99.80 is still
  charged shipping; at €100 it goes free. Test that boundary specifically — it is
  the one that hides a mistake.
- The checkout offers Germany only, and Medusa answers an address in another
  country with 400.
- The order page, the order lookup and the email name the same day under „Zahlbar
  bis".
- Submitting `/kasse` without the legal checkbox must be refused.
- Changing a quantity in the checkout must lock "Zahlungspflichtig bestellen" until
  the new total is shown.
- After "Ich habe überwiesen", the order page must still show the thank-you step when
  it is reloaded.
- The reference on the confirmation page must equal
  `metadata->>'bank_reference'` on the order in Postgres. Medusa never returns the
  metadata of an order to the store, so the page derives the reference from the order
  number, by the same definition.
