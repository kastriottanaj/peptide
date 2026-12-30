import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { displayIdForReference } from "./bank-reference"

/** The one answer to every lookup that finds nothing. */
export const ORDER_NOT_FOUND =
  "Zu diesen Angaben wurde keine Bestellung gefunden. Bitte prüfen Sie Bestellnummer und E-Mail-Adresse."

/** An order number the customer read off the confirmation, e.g. `12` or `#12`. */
const ORDER_NUMBER_PATTERN = /^#?\d{1,15}$/

/**
 * Resolve whatever the customer typed into an order number.
 *
 * The only code most customers still have is the `PE-XXXXXX` payment reference
 * from their bank transfer. Stripping non-digits from it — which this route used
 * to do — reduces `PE-QK3M7P` to `37` and looks up a completely unrelated order,
 * so a reference has to be inverted rather than scraped.
 */
function resolveDisplayId(input: string): number | null {
  const normalized = input.trim()
  if (normalized.length === 0 || normalized.length > 32) return null

  const fromReference = displayIdForReference(normalized)
  if (fromReference !== null) return fromReference

  if (!ORDER_NUMBER_PATTERN.test(normalized)) return null
  const parsed = Number.parseInt(normalized.replace("#", ""), 10)
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null
}

/**
 * The order a guest can prove is theirs, or null.
 *
 * Both the order number and the matching email are required; neither alone
 * finds anything. Callers answer null with `ORDER_NOT_FOUND` whatever the
 * reason, so a response cannot be used to test whether an order number or an
 * address exists.
 */
export async function findGuestOrder(scope: MedusaContainer, body: unknown) {
  const { orderNumber, email } = (body ?? {}) as Record<string, unknown>
  if (typeof orderNumber !== "string" || typeof email !== "string") return null

  const displayId = resolveDisplayId(orderNumber)
  const address = email.trim().toLowerCase()

  // Length-bounded before anything reaches the database, so a large body cannot
  // be used to make the query do work.
  if (displayId === null || !address || address.length > 254) return null

  // query.graph resolves the computed totals with the right version context;
  // listOrders with those fields selected throws on shipping adjustments.
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const {
    data: [order],
  } = await query.graph({
    entity: "order",
    fields: [
      "id",
      "display_id",
      "status",
      "email",
      "currency_code",
      "created_at",
      "metadata",
      "total",
      "item_subtotal",
      "item_total",
      "shipping_total",
      "discount_total",
      "items.*",
      "items.detail.*",
      "payment_collections.*",
      "fulfillments.*",
      "fulfillments.labels.*",
    ],
    // The filter type is string-shaped even though the column is numeric.
    filters: { display_id: String(displayId) },
  })

  return order?.email?.toLowerCase() === address ? order : null
}
