/**
 * The store routes behind the two order pages: the account customers transfer
 * to, the order lookup, and "Ich habe überwiesen".
 *
 * Driven through the exported handlers with a fake request, response and
 * container, like `inbox/__tests__/routes.unit.spec.ts`: what matters is what
 * they send, and above all that nothing is sent without a matching order.
 */

import { GET as bankDetailsGET } from "../../../api/store/orders/[id]/bank-details/route";
import { POST as orderLookupPOST } from "../../../api/store/order-lookup/route";
import { POST as transferReportPOST } from "../../../api/store/order-lookup/transfer-report/route";
import { config as orderAlertConfig } from "../../../subscribers/order-alert";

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

/** An order nobody has paid or shipped yet, as `query.graph` returns it. */
const OPEN_ORDER = {
  id: "order_1",
  display_id: 7,
  status: "pending",
  email: "Kunde@example.org",
  currency_code: "eur",
  created_at: new Date("2026-08-15T10:00:00.000Z"),
  metadata: null as Record<string, unknown> | null,
  total: 100,
  items: [],
  payment_collections: [
    { status: "authorized", amount: 100, captured_amount: 0, refunded_amount: 0 },
  ],
  fulfillments: [] as unknown[],
};

let order = OPEN_ORDER;

const original = { ...process.env };

beforeEach(() => {
  Object.assign(process.env, BANK_ENV);
  order = { ...OPEN_ORDER };
});

afterEach(() => {
  process.env = { ...original };
  jest.clearAllMocks();
});

const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };

/** A store holding exactly `order`, applying the filters a route passes it. */
const query = {
  graph: jest.fn(async ({ filters }: { filters: Record<string, string> }) => {
    const matches = Object.entries(filters).every(
      ([field, value]) => String(order[field as keyof typeof order]) === value,
    );
    return { data: matches ? [order] : [] };
  }),
};

/** Merges metadata into the stored order, as Medusa does. */
const orderModule = {
  updateOrders: jest.fn(async (_id: string, { metadata }: { metadata: object }) => {
    order = { ...order, metadata: { ...order.metadata, ...metadata } };
  }),
};

const eventBus = { emit: jest.fn(async () => undefined) };

const services: Record<string, unknown> = {
  logger,
  query,
  order: orderModule,
  event_bus: eventBus,
};

function fakeReq(options: { params?: Record<string, string>; body?: unknown }) {
  return {
    params: options.params ?? {},
    body: options.body,
    scope: {
      resolve: (key: string) => {
        if (key in services) return services[key];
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
    expect(res.body).toEqual({ bank: BANK, transfer_reported_at: null });
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  it("says when the transfer was reported, and nothing else from the metadata", async () => {
    const transfer_reported_at = "2026-12-31T16:00:00.000Z";
    order = { ...order, metadata: { transfer_reported_at, order_note: "internal" } };
    const res = await get("order_1");

    expect(res.body).toEqual({ bank: BANK, transfer_reported_at });
  });

  it("sends nothing about the account without a matching order", async () => {
    const res = await get("order_unknown");

    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual({ error: "Bestellung nicht gefunden." });
  });

  it("sends null, and logs which setting is missing, when one is incomplete", async () => {
    process.env.PUBLIC_BANK_IBAN = "PLATZHALTER";
    const res = await get("order_1");

    expect(res.body).toMatchObject({ bank: null });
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

  it("reports an untouched order as unpaid and unsent", async () => {
    const res = await lookup("7", "kunde@example.org");

    expect(res.body).toMatchObject({
      order: {
        status: "pending",
        payment_status: "authorized",
        fulfillment_status: "not_fulfilled",
        transfer_reported_at: null,
        shipments: [],
      },
    });
  });

  it("reports the payment, and each parcel with its tracking data", async () => {
    const shipped_at = new Date("2026-08-20T10:00:00.000Z");
    order = {
      ...order,
      payment_collections: [
        { status: "completed", amount: 100, captured_amount: 100, refunded_amount: 0 },
      ],
      fulfillments: [
        {
          shipped_at,
          canceled_at: null,
          labels: [{ tracking_number: "123", tracking_url: "https://example.org/123" }],
        },
        // Packed but not handed over, and one that was called off.
        { packed_at: shipped_at, shipped_at: null, canceled_at: null, labels: [] },
        { shipped_at, canceled_at: shipped_at, labels: [] },
      ],
    };

    const res = await lookup("7", "kunde@example.org");

    expect(res.body).toMatchObject({
      order: { payment_status: "captured", fulfillment_status: "partially_shipped" },
    });
    expect((res.body as any).order.shipments).toEqual([
      { shipped_at, tracking: [{ number: "123", url: "https://example.org/123" }] },
    ]);
  });

  it("does not hand out internal ids or raw metadata", async () => {
    order = { ...order, metadata: { note: "internal" } };
    const res = await lookup("7", "kunde@example.org");

    expect(JSON.stringify(res.body)).not.toMatch(/order_1|internal/);
  });
});

describe("POST /store/order-lookup/transfer-report", () => {
  const report = async (orderNumber: unknown, email: unknown) => {
    const res = fakeRes();
    await transferReportPOST(
      fakeReq({ body: { orderNumber, email } }),
      res as never,
    );
    return res;
  };

  it("records when the customer reported the transfer, and alerts once", async () => {
    const first = await report("7", "kunde@example.org");
    const reportedAt = (first.body as any).transfer_reported_at;

    expect(new Date(reportedAt).getTime()).not.toBeNaN();
    expect(orderModule.updateOrders).toHaveBeenCalledWith("order_1", {
      metadata: { transfer_reported_at: reportedAt },
    });

    const second = await report("7", "kunde@example.org");

    expect(second.body).toEqual({ transfer_reported_at: reportedAt });
    expect(orderModule.updateOrders).toHaveBeenCalledTimes(1);
    expect(eventBus.emit).toHaveBeenCalledTimes(1);
  });

  it("emits the event the owner's alert listens to", async () => {
    await report("7", "kunde@example.org");

    const [[event]] = eventBus.emit.mock.calls as unknown as [[{ name: string; data: object }]];
    expect(orderAlertConfig.event).toContain(event.name);
    expect(event.data).toEqual({ id: "order_1" });
  });

  it("shows up in the order lookup, and leaves the payment open", async () => {
    await report("7", "kunde@example.org");

    const res = fakeRes();
    await orderLookupPOST(
      fakeReq({ body: { orderNumber: "7", email: "kunde@example.org" } }),
      res as never,
    );
    expect(res.body).toMatchObject({
      order: {
        payment_status: "authorized",
        transfer_reported_at: expect.any(String),
      },
    });
  });

  it.each([
    ["the email does not match", "7", "someone@example.org"],
    ["the order does not exist", "8", "kunde@example.org"],
    ["the input is not text", 7, { $ne: null }],
  ])("changes nothing when %s", async (_case, number, email) => {
    const res = await report(number, email);

    expect(res.statusCode).toBe(404);
    expect(Object.keys(res.body as object)).toEqual(["error"]);
    expect(orderModule.updateOrders).not.toHaveBeenCalled();
    expect(eventBus.emit).not.toHaveBeenCalled();
  });
});
