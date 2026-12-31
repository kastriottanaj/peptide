import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { referenceForDisplayId } from "../lib/bank-reference"
import { adminOrderUrl, orderAlertAddress } from "../lib/order-email/config"
import { renderOrderAlert, renderTransferAlert } from "../lib/order-email/render"
import { sendOrderMail } from "../lib/order-email/send"

/**
 * Tells the owner that an order came in, or that its customer reports the
 * transfer. Off until `ORDER_ALERT_EMAIL` is set.
 *
 * Unlike the customer emails this leaves no "sent" marker on the order. The
 * confirmation email writes its own at the same moment, and two concurrent
 * metadata updates can lose one of them. A repeated alert does no harm.
 */
export default async function orderAlertHandler({
  event: { name, data },
  container,
}: SubscriberArgs<{ id: string }>) {
  const to = orderAlertAddress()
  if (!to) return

  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)

  const {
    data: [order],
  } = await query.graph({
    entity: "order",
    fields: ["display_id", "currency_code", "total", "metadata"],
    filters: { id: data.id },
  })
  if (!order) return

  const displayId = Number(order.display_id)
  const render = name === "order.placed" ? renderOrderAlert : renderTransferAlert

  await sendOrderMail(logger, {
    label: `Order ${data.id}: ${name} alert`,
    id: `${name}-${data.id}`,
    to,
    ...render({
      displayId,
      reference: referenceForDisplayId(displayId),
      currencyCode: order.currency_code,
      total: Number(order.total),
      adminUrl: adminOrderUrl(data.id),
      hasNote: Boolean(order.metadata?.order_note),
    }),
  })
}

export const config: SubscriberConfig = {
  event: ["order.placed", "order.transfer_reported"],
}
