# Plan — purchase journey

Spec: [../specs/2026-12-31-purchase-journey.md](../specs/2026-12-31-purchase-journey.md)

## 1. Shared parts

- [x] `storefront/src/lib/pricing.ts` + `pricing.test.ts` — `QUANTITY_OFFERS`,
      `lineTotal()`, `cartTotals()`. Produces every figure the journey shows before
      Medusa has the last word.
- [x] `storefront/src/lib/cart.ts` — `changeQuantity()` from `warenkorb.astro`, without a
      change in behaviour; `order_note` and `address_2` in the checkout types.
- [x] `storefront/src/components/CartContents.astro`, `storefront/src/lib/cart-view.ts` —
      lines, progress and totals. Consumes both of the above.

## 2. Product page and panel

- [x] `storefront/src/components/CartDrawer.astro`, `storefront/src/layouts/BaseLayout.astro`,
      `storefront/src/lib/cart-state.ts` — the panel, opened by the cart icon and by an
      event.
- [x] `storefront/src/components/AddToCart.astro`,
      `storefront/src/pages/produkte/[handle].astro` — purchase box, page order, bar on
      phones. Produces the event that opens the panel.

## 3. Cart page and checkout

- [x] `storefront/src/pages/warenkorb.astro` — `CartContents` instead of its own rows.
- [x] `storefront/src/pages/kasse.astro` — cards, `CartContents`, folded cart and bottom
      bar on phones, note. Every write to the cart goes through `withCartWrite`.

## 4. After ordering

- [x] `storefront/src/components/PaymentDetails.astro`, `TransferReport.astro`,
      `storefront/src/pages/bestellung.astro`, `storefront/src/pages/bestellung/suchen.astro`
      — payment step and thank-you step. The lookup page keeps its look.
- [x] `backend/apps/backend/src/api/store/orders/[id]/bank-details/route.ts` + test — when
      the transfer was reported, so that a reload shows the right step.

## 5. Note, privacy, documentation

- [x] `backend/apps/backend/src/subscribers/order-alert.ts`,
      `backend/apps/backend/src/lib/order-email/render.ts` + tests — the alert says that
      there is a note.
- [x] `storefront/src/pages/datenschutz.astro` — the note, and the copy of the order the
      browser keeps; the latter in `storefront/src/pages/cookie-einstellungen.astro` too.
- [x] `docs/checkout.md`.

## 6. Verify + commit

- [x] `storefront/src/lib/purchase-journey.test.ts` — what must not come back: a ticked
      box, an order button that is armed too early, a way to the checkout while closed.
- [x] Storefront gates with ordering closed and open, backend gates.
- [x] The manual checks of the spec against a local backend.
- [x] No raw hex, `git status --short` reviewed, commit.
