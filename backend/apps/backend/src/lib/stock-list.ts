import { MedusaError } from "@medusajs/framework/utils";

/**
 * Reads the counted stock, a JSON object of size and amount:
 * `{ "BPC-157 5 mg": 20, "BPC-157 10 mg": 0 }`.
 *
 * Every size on sale has to be in it, 0 included. A size left out by mistake
 * would otherwise stay uncounted and could be sold without end.
 */
export function readStockList(
  text: string,
  sizesOnSale: string[],
): Map<string, number> {
  const counted = new Map(Object.entries(JSON.parse(text) as object));

  const problems = [
    ...sizesOnSale
      .filter((size) => !counted.has(size))
      .map((size) => `${size}: is on sale but not in the list`),
    ...[...counted.keys()]
      .filter((size) => !sizesOnSale.includes(size))
      .map((size) => `${size}: is in the list but not on sale`),
    ...[...counted]
      .filter(([, amount]) => !Number.isSafeInteger(amount) || amount < 0)
      .map(([size, amount]) => `${size}: ${amount} is not a whole number`),
  ];
  if (problems.length) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Nothing was changed, the stock list needs a correction:\n${problems.join("\n")}`,
    );
  }

  return counted;
}
