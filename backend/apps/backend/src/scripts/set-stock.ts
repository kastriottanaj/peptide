import { readFile } from "node:fs/promises";
import path from "node:path";
import { MedusaContainer } from "@medusajs/framework";
import {
  ContainerRegistrationKeys,
  MedusaError,
  ProductStatus,
} from "@medusajs/framework/utils";
import {
  batchInventoryItemLevelsWorkflow,
  updateInventoryItemsWorkflow,
  updateProductVariantsWorkflow,
} from "@medusajs/medusa/core-flows";
import { readStockList } from "../lib/stock-list";

/**
 * Switches stock counting on for every size on sale and enters the counted
 * amounts from the JSON file passed as the argument (see `readStockList`). From
 * then on Medusa refuses to sell more than there is.
 *
 * Count everything on the shelf, goods promised to open orders included: Medusa
 * subtracts those itself. This is for the first count. It overwrites every
 * amount, so later changes belong in the admin, "Inventory".
 *
 * Verify without writes:
 *   SET_STOCK_DRY_RUN=true npx medusa exec ./src/scripts/set-stock.ts /path/to/stock.json
 * Apply explicitly:
 *   npx medusa exec ./src/scripts/set-stock.ts /path/to/stock.json
 */
export default async function setStock({
  container,
  args,
}: {
  container: MedusaContainer;
  args: string[];
}) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER);
  const query = container.resolve(ContainerRegistrationKeys.QUERY);
  const dryRun = process.env.SET_STOCK_DRY_RUN === "true";

  if (!args?.[0]) {
    throw new MedusaError(
      MedusaError.Types.INVALID_ARGUMENT,
      "Pass the JSON file with the counted stock as the argument.",
    );
  }

  const { data: locations } = await query.graph({
    entity: "stock_location",
    fields: ["id", "name"],
  });
  if (locations.length !== 1) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `This script knows one stock location, the shop has ${locations.length}.`,
    );
  }
  const [location] = locations;

  const readVariants = async () => {
    const { data } = await query.graph({
      entity: "variant",
      fields: [
        "id",
        "title",
        "manage_inventory",
        "allow_backorder",
        "product.title",
        "inventory_items.inventory_item_id",
        "inventory_items.inventory.location_levels.*",
      ],
      filters: { product: { status: ProductStatus.PUBLISHED } },
    });
    return data
      .map((variant) => {
        const [item] = variant.inventory_items ?? [];
        return {
          id: variant.id,
          size: `${variant.product?.title} ${variant.title}`,
          counted: variant.manage_inventory && !variant.allow_backorder,
          itemId: item?.inventory_item_id,
          level: item?.inventory?.location_levels?.find(
            (level) => level?.location_id === location.id,
          ),
        };
      })
      .sort((a, b) => a.size.localeCompare(b.size, "en", { numeric: true }));
  };

  const before = await readVariants();
  const stock = readStockList(
    await readFile(path.resolve(args[0]), "utf8"),
    before.map((variant) => variant.size),
  );

  for (const { size, counted, level } of before) {
    logger.info(
      `${size}: ${counted ? (level?.stocked_quantity ?? 0) : "not counted"} -> ${stock.get(size)}` +
        (level?.reserved_quantity
          ? `, ${level.reserved_quantity} of them promised to open orders`
          : ""),
    );
  }
  if (dryRun) {
    logger.info(`${before.length} size(s) checked, nothing changed (dry run).`);
    return;
  }

  const uncounted = before.filter((variant) => !variant.counted);
  if (uncounted.length) {
    // Also gives each size its stock item, without an amount. Until the next
    // step the shop therefore refuses to sell it, rather than selling blindly.
    await updateProductVariantsWorkflow(container).run({
      input: {
        product_variants: uncounted.map(({ id }) => ({
          id,
          manage_inventory: true,
          allow_backorder: false,
        })),
      },
    });
  }

  const variants = await readVariants();
  // Medusa names a stock item after the size alone, so the admin would list
  // "10 mg" once for every product.
  await updateInventoryItemsWorkflow(container).run({
    input: {
      updates: variants.map(({ itemId, size }) => ({ id: itemId!, title: size })),
    },
  });

  const levels = variants.map(({ size, itemId, level }) => ({
    id: level?.id,
    inventory_item_id: itemId!,
    location_id: location.id,
    stocked_quantity: stock.get(size)!,
  }));
  await batchInventoryItemLevelsWorkflow(container).run({
    input: {
      create: levels.filter((level) => !level.id).map(({ id, ...level }) => level),
      update: levels.filter((level) => level.id),
    },
  });

  logger.info(`${levels.length} size(s) counted at "${location.name}".`);
}
