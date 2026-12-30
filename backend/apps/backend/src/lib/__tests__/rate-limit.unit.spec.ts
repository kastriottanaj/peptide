type Limit = (req: any, res: any, next: () => void) => void
let limitRequests: Limit
let limitSignIns: Limit

beforeEach(() => {
  // The counts live in the module, so every test gets its own.
  jest.isolateModules(() => {
    ;({ limitRequests, limitSignIns } = require("../rate-limit"))
  })
})

/** One request, and whether it got through. */
function request(ip: string, limit = limitRequests): "answered" | number {
  const next = jest.fn()
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() }
  limit({ ip }, res, next)
  return next.mock.calls.length ? "answered" : res.status.mock.calls[0][0]
}

const requests = (count: number, ip: string) =>
  Array.from({ length: count }, () => request(ip))

describe("limitRequests", () => {
  it("refuses the 21st request, and answers again ten minutes later", () => {
    jest.useFakeTimers()
    expect(requests(20, "203.0.113.5")).toEqual(Array(20).fill("answered"))
    expect(request("203.0.113.5")).toBe(429)

    jest.advanceTimersByTime(10 * 60 * 1000)
    expect(request("203.0.113.5")).toBe("answered")
    jest.useRealTimers()
  })

  it("does not make one client pay for another", () => {
    requests(21, "203.0.113.5")

    expect(request("203.0.113.6")).toBe("answered")
  })

  it("counts an IPv6 network as one client, whichever address it uses", () => {
    requests(20, "2001:db8:1:2::1")

    expect(request("2001:db8:1:2:aaaa:bbbb:cccc:dddd")).toBe(429)
    expect(request("2001:db8:1:3::1")).toBe("answered")
  })
})

describe("limitSignIns", () => {
  it("refuses the 11th attempt, and keeps a count of its own", () => {
    requests(21, "203.0.113.5")

    for (let attempt = 1; attempt <= 10; attempt++) {
      expect(request("203.0.113.5", limitSignIns)).toBe("answered")
    }
    expect(request("203.0.113.5", limitSignIns)).toBe(429)
  })
})
