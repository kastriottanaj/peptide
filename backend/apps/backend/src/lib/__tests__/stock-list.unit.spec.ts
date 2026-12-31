import { readStockList } from "../stock-list"

const SIZES = ["BPC-157 5 mg", "BPC-157 10 mg"]

describe("stock list", () => {
  it("reads the amount of every size, 0 included", () => {
    const list = readStockList('{"BPC-157 5 mg": 20, "BPC-157 10 mg": 0}', SIZES)
    expect([...list]).toEqual([
      ["BPC-157 5 mg", 20],
      ["BPC-157 10 mg", 0],
    ])
  })

  it("refuses a list that leaves a size out, and names it", () => {
    expect(() => readStockList('{"BPC-157 5 mg": 20}', SIZES)).toThrow(
      "BPC-157 10 mg: is on sale but not in the list"
    )
  })

  it("refuses a name that no size on sale has", () => {
    expect(() =>
      readStockList('{"BPC-157 5 mg": 1, "BPC-157 10 mg": 1, "BPC 157 5mg": 9}', SIZES)
    ).toThrow("BPC 157 5mg: is in the list but not on sale")
  })

  it.each(["-1", "1.5", '"20"', "null"])("refuses %s as an amount", (amount) => {
    expect(() =>
      readStockList(`{"BPC-157 5 mg": ${amount}, "BPC-157 10 mg": 1}`, SIZES)
    ).toThrow("is not a whole number")
  })
})
