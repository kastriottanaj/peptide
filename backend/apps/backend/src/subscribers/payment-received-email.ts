import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { referenceForDisplayId } from "../lib/bank-reference"
import { orderEmailEnabled, siteUrl } from "../lib/order-email/config"
import { renderPaymentEmail } from "../lib/order-email/render"
import { sendOrderMail } from "../lib/order-email/send"

/**
 * Tells the customer that their transfer has arrived.
 *
 * Runs when an admin captures the payment, which they do after seeing the money
 * in the bank account. See docs/specs/2026-12-30-order-steps.md.
 */
export default async function paymentReceivedEmailHandler({
  event: { data },
  container,
}: SubscriberArgs<{ id: string }>) {
  if (!orderEmailEnabled()) return

  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)

  const {
    data: [payment],
  } = await query.graph({
    entity: "payment",
    fields: [
      "amount",
      "currency_code",
      "payment_collection.status",
      "payment_collection.order.id",
      "payment_collection.order.display_id",
      "payment_collection.order.email",
      "payment_collection.order.metadata",
    ],
    filters: { id: data.id },
  })

  // Capturing part of the amount leaves the collection open. That customer has
  // not paid yet, so they must not read that they have.
  const collection = payment?.payment_collection
  if (collection?.status !== "completed") return

  const order = collection.order
  if (!order?.email || order.metadata?.payment_email_sent_at) return

  const displayId = Number(order.display_id)
  const sent = await sendOrderMail(logger, {
    label: `Order ${order.id}: payment email`,
    id: `payment-${data.id}`,
    to: order.email,
    ...renderPaymentEmail({
      displayId,
      reference: referenceForDisplayId(displayId),
      currencyCode: payment.currency_code,
      amount: Number(payment.amount),
      siteUrl: siteUrl(),
    }),
  })
  if (!sent) return

  await container.resolve(Modules.ORDER).updateOrders(order.id, {
    metadata: { payment_email_sent_at: new Date().toISOString() },
  })
}

export const config: SubscriberConfig = {
  event: "payment.captured",
}
