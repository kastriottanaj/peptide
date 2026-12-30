import {
  getLastFulfillmentStatus,
  getLastPaymentStatus,
} from "@medusajs/core-flows";
import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { OrderDetailDTO } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { referenceForDisplayId } from "../../../lib/bank-reference";
import { bankDetailsForCustomer } from "../../../lib/order-email/config";
import { findGuestOrder, ORDER_NOT_FOUND } from "../../../lib/order-lookup";
import { customerTracking } from "../../../lib/order-tracking";

/**
 * Guest order lookup by order number + email.
 *
 * Payment is bank transfer and the payment reference is shown only on the
 * confirmation page, so a customer who closes that tab currently has no way to
 * pay correctly. Medusa's store API cannot list guest orders by email (rightly
 * so), hence this route. It is also where a customer sees whether the money
 * arrived and whether the parcel left.
 *
 * Security posture:
 *  - Both the order number AND the matching email are required; neither alone
 *    reveals anything.
 *  - Every failure returns the same generic message, so the response cannot be
 *    used to test whether an order number or an address exists.
 *  - POST rather than GET, so the email does not end up in access logs,
 *    browser history or referrer headers.
 *  - Only the fields the customer needs to pay and to follow the order are
 *    returned — no address, no customer record, no internal ids.
 *
 * Not rate-limited at the application layer. Put that in front of it (Cloudflare
 * or similar) before this is publicly reachable — see docs/go-live-checklist.md.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const logger = req.scope.resolve(ContainerRegistrationKeys.LOGGER);

  try {
    const order = await findGuestOrder(req.scope, req.body);
    if (!order) return res.status(404).json({ error: ORDER_NOT_FOUND });

    const metadata = (order.metadata ?? {}) as Record<string, unknown>;
    // Medusa's own calculation, so this page and the admin cannot disagree.
    const detail = order as unknown as OrderDetailDTO;

    return res.json({
      order: {
        display_id: order.display_id,
        email: order.email,
        currency_code: order.currency_code,
        created_at: order.created_at,
        status: order.status,
        payment_status: getLastPaymentStatus(detail),
        fulfillment_status: getLastFulfillmentStatus(detail),
        transfer_reported_at: metadata.transfer_reported_at ?? null,
        shipments: (order.fulfillments ?? []).flatMap((parcel) =>
          parcel?.shipped_at && !parcel.canceled_at
            ? [
                {
                  shipped_at: parcel.shipped_at,
                  tracking: customerTracking(parcel.labels),
                },
              ]
            : [],
        ),
        // Derive when the subscriber has not written it yet, rather than
        // returning null and leaving the customer without the code they need
        // to pay. Both paths use the same definition, so they cannot disagree.
        bank_reference:
          typeof metadata.bank_reference === "string" && metadata.bank_reference
            ? metadata.bank_reference
            : typeof order.display_id === "number"
              ? referenceForDisplayId(order.display_id)
              : null,
        item_subtotal: order.item_subtotal,
        item_total: order.item_total,
        shipping_total: order.shipping_total,
        discount_total: order.discount_total,
        total: order.total,
        items: (order.items ?? []).map((item: any) => ({
          title: item.product_title ?? item.title,
          variant_title: item.variant_title,
          quantity: item.quantity,
          total: item.total,
        })),
      },
      bank: bankDetailsForCustomer(logger),
    });
  } catch (error) {
    logger.error(`Order lookup failed: ${error}`);
    return res.status(404).json({ error: ORDER_NOT_FOUND });
  }
}
