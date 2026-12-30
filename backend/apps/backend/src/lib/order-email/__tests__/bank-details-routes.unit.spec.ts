/**
 * The two store routes that hand out the account customers transfer to.
 *
 * Driven through the exported handlers with a fake request, response and
 * container, like `inbox/__tests__/routes.unit.spec.ts`: what matters is what
 * they send, and above all that nothing is sent without a matching order.
 */

import { GET as bankDetailsGET } from "../../../api/store/orders/[id]/bank-details/route";
import { POST as orderLookupPOST } from "../../../api/store/order-lookup/route";

const BANK_ENV = {
  PUBLIC_BANK_ACCOUNT_HOLDER: "Erika Mustermann",
  PUBLIC_BANK_IBAN: "DE02120300000000202051",
  PUBLIC_BANK_BIC: "BYLADEM1001",
  PUBLIC_BANK_NAME: "Musterbank",
};

const BANK = {
  accountHolder: "Erika Mustermann",
  iban: "DE02120300000000202051",
  bic: "BYLADEM1001",
  bankName: "Musterbank",
};

const ORDER = {
  id: "order_1",
  display_id: 7,
  email: "Kunde@example.org",
  currency_code: "eur",
  created_at: new Date("2026-08-15T10:00:00.000Z"),
  metadata: null,
  total: 100,
  items: [],
};

const original = { ...process.env };

beforeEach(() => {
  Object.assign(process.env, BANK_ENV);
});

afterEach(() => {
  process.env = { ...original };
  jest.clearAllMocks();
});

const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };

/** A store holding exactly `ORDER`, applying the filters a route passes it. */
const query = {
  graph: jest.fn(async ({ filters }: { filters: Record<string, string> }) => {
    const matches = Object.entries(filters).every(
      ([field, value]) => String(ORDER[field as keyof typeof ORDER]) === value,
    );
    return { data: matches ? [ORDER] : [] };
  }),
};

function fakeReq(options: { params?: Record<string, string>; body?: unknown }) {
  return {
    params: options.params ?? {},
    body: options.body,
    scope: {
      resolve: (key: string) => {
        if (key === "logger") return logger;
        if (key === "query") return query;
        throw new Error(`unexpected resolve(${key})`);
      },
    },
  } as never;
}

function fakeRes() {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    headers: {} as Record<string, string>,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      res.body = payload;
      return res;
    },
    setHeader(name: string, value: string) {
      res.headers[name.toLowerCase()] = value;
      return res;
    },
  };
  return res;
}

describe("GET /store/orders/:id/bank-details", () => {
  const get = async (id: string) => {
    const res = fakeRes();
    await bankDetailsGET(fakeReq({ params: { id } }), res as never);
    return res;
  };

  it("sends the account for an existing order, and never from a cache", async () => {
    const res = await get("order_1");

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ bank: BANK });
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  it("sends nothing about the account without a matching order", async () => {
    const res = await get("order_unknown");

    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual({ error: "Bestellung nicht gefunden." });
  });

  it("sends null, and logs which setting is missing, when one is incomplete", async () => {
    process.env.PUBLIC_BANK_IBAN = "PLATZHALTER";
    const res = await get("order_1");

    expect(res.body).toEqual({ bank: null });
    expect(logger.error).toHaveBeenCalledWith(
      expect.stringContaining("PUBLIC_BANK_IBAN"),
    );
  });
});

describe("POST /store/order-lookup", () => {
  const lookup = async (orderNumber: string, email: string) => {
    const res = fakeRes();
    await orderLookupPOST(fakeReq({ body: { orderNumber, email } }), res as never);
    return res;
  };

  it("sends the account with the order", async () => {
    const res = await lookup("7", "kunde@example.org");

    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ order: { display_id: 7 }, bank: BANK });
  });

  it.each([
    ["the email does not match", "7", "someone@example.org"],
    ["the order does not exist", "8", "kunde@example.org"],
    ["the input is empty", "", ""],
  ])("sends only the generic error when %s", async (_case, number, email) => {
    const res = await lookup(number, email);

    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(Object.keys(res.body as object)).toEqual(["error"]);
  });
});
