import { requirePublicFields } from "../public-fields"

/** What a request with this `fields` value gets. */
function answer(fields?: unknown): "answered" | number {
  const next = jest.fn()
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() }
  requirePublicFields({ query: { fields } } as any, res as any, next)
  return next.mock.calls.length ? "answered" : res.status.mock.calls[0][0]
}

describe("requirePublicFields", () => {
  it.each([
    ["no fields", undefined],
    [
      "the catalog",
      "id,title,handle,description,thumbnail,metadata,updated_at,*images,*variants,+variants.inventory_quantity,*variants.options,*variants.calculated_price,*categories",
    ],
    ["the categories", "id,name,handle,description"],
    ["what is left of one size", "+inventory_quantity"],
    ["a cart", "*items,+items.total,+items.subtotal"],
    ["an order", "+metadata"],
    ["an order whose + was not escaped", " metadata"],
  ])("answers what the storefront asks for: %s", (_name, fields) => {
    expect(answer(fields)).toBe("answered")
  })

  it.each([
    ["another relation", "id,region.name"],
    ["a relation behind a known one", "items.variant.product"],
    ["everything behind a known one", "variants.*"],
    ["everything", "*"],
    ["two markers", "+*items"],
    ["a list", ["id", "name"]],
    ["an object", { a: "id" }],
  ])("refuses the rest: %s", (_name, fields) => {
    expect(answer(fields)).toBe(400)
  })
})
