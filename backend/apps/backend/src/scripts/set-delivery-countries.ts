import { MedusaContainer } from "@medusajs/framework";
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils";
import { updateRegionsWorkflow } from "@medusajs/medusa/core-flows";

/**
 * The countries the shop delivers to: only Germany for now (2026-12-31, owner
 * decision). The checkout offers exactly these, and Medusa refuses an address in
 * any other.
 *
 * The storefront says the same in fixed text, which has to change with this list:
 * `versand-zahlung`, `agb`, `contact` and `about` under `storefront/src/pages`.
 * Outside Germany the shipping fee is a different one, see `seed-shipping.ts`. The
 * cart quotes the German one, see `cartTotals()` in `storefront/src/lib/pricing.ts`.
 *
 * Idempotent. Run with:
 *   npx medusa exec ./src/scripts/set-delivery-countries.ts
 */
const COUNTRIES = ["de"];

export default async function setDeliveryCountries({
  container,
}: {
  container: MedusaContainer;
}) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER);
  const query = container.resolve(ContainerRegistrationKeys.QUERY);

  const { data: regions } = await query.graph({
    entity: "region",
    fields: ["id", "countries.iso_2"],
  });
  if (regions.length !== 1) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `This script knows one region, the shop has ${regions.length}.`,
    );
  }
  const [region] = regions;

  await updateRegionsWorkflow(container).run({
    input: { selector: { id: region.id }, update: { countries: COUNTRIES } },
  });

  const before = region.countries.map((country) => country?.iso_2).sort();
  logger.info(`Delivery countries: ${before.join(", ")} -> ${COUNTRIES.join(", ")}`);
}
