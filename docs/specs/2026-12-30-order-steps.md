# Spec — order steps after checkout

**Date:** 2026-12-30
**Status:** scope approved by owner 2026-12-30; built on `feat/order-steps`, not
merged and not deployed
**Extends:** [2026-08-15-order-confirmation-email.md](2026-08-15-order-confirmation-email.md),
which left shipping and status emails out

## Goal

Close the gap between "order placed" and "parcel received". Today the customer
gets one email and then hears nothing: not that the money arrived, not that the
parcel left, and the order lookup shows the same thing before and after both.
The owner is not told about a new order either and has to look.

Six steps, all of them approved together:

1. An email to the customer when the payment is recorded.
2. An email to the customer when a parcel is marked as shipped.
3. An alert to the owner for every new order.
4. A button "Ich habe überwiesen", so the customer can say the money is on its way.
5. Copy buttons next to the payment details.
6. Payment and shipping status in the order lookup.

## What already exists

- `order-confirmation-email.ts` and the hardened `MailSender` from the inbox.
- Medusa emits `payment.captured` when an admin captures a payment, and
  `shipment.created` when an admin marks a fulfillment as shipped. Nothing new
  has to be clicked.
- Medusa computes `payment_status` and `fulfillment_status` for the admin with
  `getLastPaymentStatus` and `getLastFulfillmentStatus`. Both are exported.
- `/store/order-lookup` already proves who may see an order: order number plus
  matching email, one generic error for every failure.

## Design

| File | Role |
|---|---|
| `lib/order-email/send.ts` | Sends one finished order email. Used by all four senders below |
| `lib/order-email/render.ts` | The texts. Pure, unit tested |
| `subscribers/order-confirmation-email.ts` | Unchanged for the customer; now sends through `send.ts` |
| `subscribers/payment-received-email.ts` | `payment.captured` → customer |
| `subscribers/shipping-email.ts` | `shipment.created` → customer |
| `subscribers/order-alert.ts` | `order.placed`, `order.transfer_reported` → owner |
| `lib/order-lookup.ts` | Finds an order by number + email. Used by both routes below |
| `api/store/order-lookup/route.ts` | Adds status, shipments and the report date |
| `api/store/order-lookup/transfer-report/route.ts` | Records "Ich habe überwiesen" |
| `components/PaymentDetails.astro` | Payment details, copy buttons and the button, for both order pages |
| `components/OrderStatus.astro` | Payment and shipping status, for both order pages |

Decisions worth stating:

1. **The two customer emails follow `ORDER_EMAIL_ENABLED`.** It is the permission
   to email customers about their order, and these are emails about their order.
   It is already `true` on production, so both start with the deploy that ships
   them, the next time an admin captures a payment or marks a parcel as shipped.
2. **"Payment received" is sent only when the payment is complete.** A part
   payment leaves the payment collection open, and telling that customer they
   have paid would be wrong.
3. **The shipping email is sent per parcel**, lists what that parcel contains,
   and respects the "Send notification" switch in the admin form. It names a
   tracking number or link only when one was entered. The form stores `#` for an
   empty link, which must never reach a customer.
4. **Each email is sent once.** `payment_email_sent_at` on the order and
   `shipping_email_sent_at` on the fulfillment are written only after the mail
   server accepted the message, like `confirmation_email_sent_at`.
5. **The owner's address is its own setting, `ORDER_ALERT_EMAIL`.** Unset means no
   alerts. The alert names the order, the amount, the reference and a link to the
   admin. It carries no customer data, because the address may be a private
   mailbox outside the shop's own provider.
6. **"Ich habe überwiesen" is a statement, not a payment.** It stores
   `transfer_reported_at` and alerts the owner. It never touches the payment
   status: only an admin who has seen the money does that. The first report
   counts, a repeated one changes nothing.
7. **The status is Medusa's own**, translated to German and nothing else, so the
   customer and the admin cannot be shown different states.
8. **Once nothing is due, the payment details disappear** from both order pages.
   A customer who has paid must not be asked to transfer again.
9. **Copied values are ready to paste:** the IBAN without spaces, the amount
   without a currency sign.
10. **The privacy page describes all of it:** the emails (only while they are
    switched on), the stored report, and what the order lookup shows.

## Non-goals

- **No carrier, delivery-time or tracking promise.** None is decided. The emails
  and pages only repeat what an admin entered.
- **No automatic matching of bank transfers.** An admin still captures payments.
- **No emails for cancellation, refund or delivery.**
- **No retries.** A failed email is logged and stays unmarked, as today.
- **No change to ordering.** It stays paused.

## Verification

```bash
cd backend && npm run lint && npm run build && npm run test
cd ../storefront && npm run typecheck && npm run build && npm run test
```

Manually, locally, against a fake mail server:

- A test order produces the confirmation and one alert.
- "Ich habe überwiesen" produces one alert, survives a reload, and a second click
  sends nothing.
- Capturing the payment in the admin produces one email; the payment details
  disappear from both order pages.
- Marking a parcel as shipped produces one email with the tracking data entered,
  and none with "Send notification" switched off.
- Every copy button puts the expected value on the clipboard.
- Both order pages are usable by keyboard and at 360 px width.
