import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { Modules } from "@medusajs/framework/utils";
import { findGuestOrder, ORDER_NOT_FOUND } from "../../../../lib/order-lookup";

/**
 * "Ich habe überwiesen": the customer says the money is on its way.
 *
 * Takes the same proof as the order lookup, and records the statement without
 * believing it: the payment status is untouched, because only an admin who has
 * seen the money may change that. The first report counts. Repeating it returns
 * the same date and alerts nobody.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const order = await findGuestOrder(req.scope, req.body);
  if (!order) return res.status(404).json({ error: ORDER_NOT_FOUND });

  const reportedAt = order.metadata?.transfer_reported_at;
  if (reportedAt) return res.json({ transfer_reported_at: reportedAt });

  const now = new Date().toISOString();
  await req.scope.resolve(Modules.ORDER).updateOrders(order.id, {
    metadata: { transfer_reported_at: now },
  });
  await req.scope.resolve(Modules.EVENT_BUS).emit({
    name: "order.transfer_reported",
    data: { id: order.id },
  });

  return res.json({ transfer_reported_at: now });
}
