import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { orderEmailEnabled, siteUrl } from "../lib/order-email/config"
import { renderShippingEmail } from "../lib/order-email/render"
import { sendOrderMail } from "../lib/order-email/send"
import { customerTracking } from "../lib/order-tracking"

/**
 * Tells the customer that a parcel is on its way.
 *
 * Runs when an admin marks a fulfillment as shipped. An order can leave in
 * several parcels, so there is one email per parcel and each lists its own
 * contents. See docs/specs/2026-12-30-order-steps.md.
 */
export default async function shippingEmailHandler({
  event: { data },
  container,
}: SubscriberArgs<{ id: string; no_notification?: boolean }>) {
  // `no_notification` is the "Send notification" switch in the admin form.
  if (!orderEmailEnabled() || data.no_notification) return

  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)

  const {
    data: [parcel],
  } = await query.graph({
    entity: "fulfillment",
    fields: [
      "metadata",
      "items.*",
      "labels.*",
      "order.id",
      "order.display_id",
      "order.email",
      "order.items.*",
    ],
    filters: { id: data.id },
  })

  const order = parcel?.order
  if (!order?.email || parcel.metadata?.shipping_email_sent_at) return

  // The names come from the order: a fulfillment item is titled with the pack
  // size alone.
  const lines = parcel.items.map((item) => {
    const ordered = order.items?.find((line) => line?.id === item.line_item_id)
    return {
      title: ordered?.product_title ?? ordered?.title ?? item.title,
      variantTitle: ordered?.variant_title,
      quantity: Number(item.quantity),
    }
  })

  const sent = await sendOrderMail(logger, {
    label: `Order ${order.id}: shipping email for ${data.id}`,
    id: `shipment-${data.id}`,
    to: order.email,
    ...renderShippingEmail({
      displayId: Number(order.display_id),
      lines,
      tracking: customerTracking(parcel.labels),
      siteUrl: siteUrl(),
    }),
  })
  if (!sent) return

  await container.resolve(Modules.FULFILLMENT).updateFulfillment(data.id, {
    metadata: { shipping_email_sent_at: new Date().toISOString() },
  })
}

export const config: SubscriberConfig = {
  event: "shipment.created",
}
