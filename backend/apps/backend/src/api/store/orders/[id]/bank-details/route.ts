import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { bankDetailsForCustomer } from "../../../../../lib/order-email/config";

/**
 * What the confirmation page of one order needs beyond Medusa's own answer.
 *
 * The account to transfer to is sent with an order rather than built into the
 * static page, so it reaches the customer who has to pay and nobody else.
 *
 * When the customer reported the transfer is kept in the metadata of the order,
 * which `GET /store/orders/:id` never returns, whatever fields it is asked for.
 *
 * Knowing the order id is the same proof that route already accepts from a guest.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const logger = req.scope.resolve(ContainerRegistrationKeys.LOGGER);
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY);

  // After a change of account, a cached copy would send money to the old one.
  res.setHeader("Cache-Control", "no-store");

  const {
    data: [order],
  } = await query.graph({
    entity: "order",
    fields: ["id", "metadata"],
    filters: { id: req.params.id },
  });

  if (!order) {
    return res.status(404).json({ error: "Bestellung nicht gefunden." });
  }

  return res.json({
    bank: bankDetailsForCustomer(logger),
    transfer_reported_at: order.metadata?.transfer_reported_at ?? null,
  });
}
