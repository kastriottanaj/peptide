import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { MedusaContainer } from "@medusajs/framework";
import {
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils";
import {
  updateProductsWorkflow,
  uploadFilesWorkflow,
} from "@medusajs/medusa/core-flows";

const SUFFIX = "-forschungspeptid.webp";

/**
 * Gives each product its picture, `<handle>-forschungspeptid.webp` from the
 * folder passed as the argument. A product that already has a picture is left
 * alone, so this never replaces one chosen in the admin and is safe to re-run.
 *
 * The pictures are computer-generated: they show a label design, not the goods.
 *
 * Verify without writes:
 *   PRODUCT_PICTURES_DRY_RUN=true npx medusa exec ./src/scripts/add-product-pictures.ts ./src/scripts/product-pictures
 * Apply explicitly:
 *   npx medusa exec ./src/scripts/add-product-pictures.ts ./src/scripts/product-pictures
 */
export default async function addProductPictures({
  container,
  args,
}: {
  container: MedusaContainer;
  args: string[];
}) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER);
  const query = container.resolve(ContainerRegistrationKeys.QUERY);
  const dryRun = process.env.PRODUCT_PICTURES_DRY_RUN === "true";

  if (!args?.[0]) {
    throw new MedusaError(
      MedusaError.Types.INVALID_ARGUMENT,
      "Pass the folder with the pictures as the argument.",
    );
  }
  const folder = path.resolve(args[0]);
  const filenames = (await readdir(folder))
    .filter((filename) => filename.endsWith(SUFFIX))
    .sort();

  const { data: products } = await query.graph({
    entity: "product",
    fields: ["id", "title", "handle", "thumbnail", "images.id"],
  });

  let added = 0;

  for (const filename of filenames) {
    const handle = filename.slice(0, -SUFFIX.length);
    const product = products.find((candidate) => candidate.handle === handle);

    if (!product) {
      logger.warn(`${filename}: there is no product "${handle}". Skipped.`);
      continue;
    }
    if (product.thumbnail || product.images?.length) {
      logger.info(`${product.title}: already has a picture. Left alone.`);
      continue;
    }
    if (dryRun) {
      logger.info(`${product.title}: would get ${filename}.`);
      continue;
    }

    const { result: files } = await uploadFilesWorkflow(container).run({
      input: {
        files: [
          {
            filename,
            mimeType: "image/webp",
            content: await readFile(path.join(folder, filename), "base64"),
            access: "public",
          },
        ],
      },
    });
    const { url } = files[0];

    await updateProductsWorkflow(container).run({
      input: {
        selector: { id: product.id },
        update: { images: [{ url }], thumbnail: url },
      },
    });

    added += 1;
    logger.info(`${product.title}: ${url}`);
  }

  logger.info(
    `${filenames.length} picture(s) checked, ${added} added${dryRun ? " (dry run)" : ""}.`,
  );
}
