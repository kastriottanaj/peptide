# Spec — purchase journey

**Date:** 2026-12-31
**Status:** requested by the owner 2026-12-31 ("make the same purchase journey" as the
reference shop)
**Extends:** [2026-07-26-checkout-workflow.md](2026-07-26-checkout-workflow.md) and
[2026-12-30-order-steps.md](2026-12-30-order-steps.md)

## Goal

Lead a customer from the product to the transfer in the same steps as the reference
shop. The steps exist here already, but each one is harder than it has to be:

- The purchase box is the last thing on the product page, below the analysis documents.
- After adding a product, only a small link shows the way to the cart.
- The cart shows no pictures, and leaves the shipping cost to the checkout.
- On a phone, the checkout shows what the order costs only at its very end.
- After ordering, one page shows the payment, the thanks and the items all at once.

## The journey

| Step | Where | What the customer sees |
|---|---|---|
| 1. Choose | `/produkte/<handle>/` | Title and text, then picture and purchase box side by side: pack size, quantity with the discount it earns, total, one button with the price on it. On a phone a bar at the bottom leads to the box |
| 2. Cart | panel from the right, on every page | Opens after adding and from the cart icon: what is missing until free shipping, lines with picture and quantity, totals with shipping, "Zur Kasse" |
| 3. Checkout | `/kasse/` | One page: contact and address, discount code, shipping, payment, note, confirmations; beside it the cart, which can still be changed. On a phone the cart is folded at the top, and total and button stay at the bottom |
| 4. Pay | `/bestellung/?id=…` | The order is placed. Bank details with copy buttons, the order beside them, "Ich habe überwiesen" |
| 5. Thanks | the same page, after that button | What was reported, the order at a glance, the bank details folded away |

`/warenkorb/` stays: the cart icon links there without JavaScript or in a new tab, and it
shows the same as the panel.

## Design

| File | Role |
|---|---|
| `lib/pricing.ts` | `QUANTITY_OFFERS`, `lineTotal()`, `cartTotals()`. Display only, as before |
| `lib/cart.ts` | `changeQuantity()`, moved here from the cart page: falls back to what is in stock |
| `lib/cart-state.ts` | Remembers the cart last announced, for a view that starts later |
| `lib/cart-view.ts` | Fills and operates `CartContents`, for all three places below |
| `components/CartContents.astro` | Lines, free-shipping progress, totals |
| `components/CartPlaceholder.astro` | What stands there while the cart is loading or empty |
| `components/CartDrawer.astro` | The panel. In `BaseLayout.astro`, and only while ordering is open |
| `components/AddToCart.astro` | The purchase box |
| `components/PaymentDetails.astro` | Bank details only |
| `components/TransferReport.astro` | "Ich habe überwiesen", split off so that it can stand beside the order |
| `pages/warenkorb.astro`, `pages/kasse.astro`, `pages/bestellung.astro`, `pages/produkte/[handle].astro` | The steps |
| `store/orders/[id]/bank-details` in the backend | Also says when the transfer was reported, which Medusa's own route leaves out. The page needs it to show the right step |
| `order-alert` in the backend | Tells the owner that there is a note |

Decisions worth stating:

1. **The cart quotes shipping.** Delivery is to one country at one rate, so the cart and
   the panel can show the total the order will cost. Once the checkout has set a shipping
   option, Medusa's own figures are shown.
2. **The quantity cards come from our own discount tiers** (1, 3, 5 and 10 units). No price
   and no discount changes.
3. **The order button stays "Zahlungspflichtig bestellen"** and stays disabled while the
   total on screen and the cart on the server can disagree. That now includes a changed
   quantity.
4. **Company name and business confirmation stay as they are**, and no box is ticked in
   advance.
5. **The customer can leave a note.** It is stored as `order_note` in the metadata of the
   order. The admin shows metadata only after a click, so the owner's alert says that
   there is one. It does not quote it: the alert carries no customer data.
6. **Reporting a transfer changes the page, not the order.** The bank details stay
   reachable afterwards, because a customer may have clicked too early.
7. **The panel is a native modal `<dialog>`**, so the browser keeps the focus inside, closes
   it with Esc and gives the focus back.
8. **While ordering is closed there is no panel.** The product page keeps its new order and
   shows sizes and prices as a plain list, as it does today.

## Non-goals

- **No opening of the shop.** Ordering stays paused.
- **No change to prices, discounts, shipping cost, delivery country or payment term.**
- **No tax statement.** Whether prices contain VAT is not decided.
- **No carrier and no delivery time.** Neither is known.
- **No free gifts, comparison prices or "you save in total" figures.**
- **No purity on the purchase path**, see `AGENTS.md`.
- **No messenger button, newsletter or second payment method.**
- **No purchase tracking.** Cart, checkout and order pages stay unmeasured.

## Verification

```bash
cd storefront && npm run typecheck && npm run build && npm run test   # closed and open
cd ../backend && npm run lint && npm run build && npm run test
```

Manually, against a local backend with ordering open, in Chromium, WebKit and Firefox, at
360, 390 and 1280 px:

- The total in the purchase box equals the line in the cart, for every size and tier.
- One order from the product page to the thank-you step.
- Changing a quantity in the checkout locks the button until the new total is shown.
- Asking for more than is in stock names what is left, in all three places.
- The whole way by keyboard: the panel opens, holds the focus, and returns it.
- Nothing scrolls sideways, and no bar covers the field that has the focus.
- A cart left from before the pause can still be viewed while ordering is closed.
