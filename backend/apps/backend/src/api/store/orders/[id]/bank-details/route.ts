import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { bankDetailsForCustomer } from "../../../../../lib/order-email/config";

/**
 * The account to transfer to, for the confirmation page of one order.
 *
 * Sent with an order rather than built into the static page, so it reaches the
 * customer who has to pay and nobody else. Knowing the order id is the same
 * proof `GET /store/orders/:id` already accepts from a guest.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const logger = req.scope.resolve(ContainerRegistrationKeys.LOGGER);
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY);

  // After a change of account, a cached copy would send money to the old one.
  res.setHeader("Cache-Control", "no-store");

  const { data: orders } = await query.graph({
    entity: "order",
    fields: ["id"],
    filters: { id: req.params.id },
  });

  if (!orders[0]) {
    return res.status(404).json({ error: "Bestellung nicht gefunden." });
  }

  return res.json({ bank: bankDetailsForCustomer(logger) });
}
