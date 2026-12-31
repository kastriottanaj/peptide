import type {
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"

/**
 * Everything the storefront names in `fields`. The store API answers these and
 * nothing else, so a field that a page newly needs has to be added here too.
 */
const PUBLIC_FIELDS = new Set([
  "id",
  "name",
  "title",
  "handle",
  "description",
  "thumbnail",
  "metadata",
  "updated_at",
  "images",
  "categories",
  "variants",
  "variants.inventory_quantity",
  "variants.options",
  "variants.calculated_price",
  "inventory_quantity",
  "items",
  "items.total",
  "items.subtotal",
])

/** `+` and `*` in front of a name are Medusa's. An unescaped `+` arrives as a space. */
const isPublic = (field: string) => PUBLIC_FIELDS.has(field.replace(/^[+* ]/, ""))

export function requirePublicFields(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction,
) {
  const { fields } = req.query
  if (fields === undefined) return next()
  if (typeof fields === "string" && fields.split(",").every(isPublic)) {
    return next()
  }

  res.status(400).json({
    type: "invalid_data",
    message: "The store API does not offer one of these fields.",
  })
}
