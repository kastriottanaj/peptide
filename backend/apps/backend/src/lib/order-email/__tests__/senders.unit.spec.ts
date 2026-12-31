/**
 * The subscribers that send order emails, driven through their exported
 * handlers with a fake container and a fake mail server.
 *
 * What matters is who gets a message and when: never twice, never before the
 * thing it reports has happened, and never marked as sent when it was not.
 */

import orderAlert from "../../../subscribers/order-alert"
import orderConfirmation from "../../../subscribers/order-confirmation-email"
import paymentReceived from "../../../subscribers/payment-received-email"
import shipping from "../../../subscribers/shipping-email"
import { createMailSender } from "../../inbox/smtp"

jest.mock("../../inbox/smtp", () => ({ createMailSender: jest.fn() }))

const ENV = {
  ORDER_EMAIL_ENABLED: "true",
  ORDER_ALERT_EMAIL: "owner@example.org",
  PUBLIC_SITE_URL: "https://shop.example.org",
  PUBLIC_MEDUSA_BACKEND_URL: "https://api.example.org",
  PUBLIC_BANK_ACCOUNT_HOLDER: "Erika Mustermann",
  PUBLIC_BANK_IBAN: "DE02120300000000202051",
  PUBLIC_BANK_BIC: "BYLADEM1001",
  PUBLIC_BANK_NAME: "Musterbank",
  INBOX_SMTP_ENABLED: "true",
  INBOX_SMTP_HOST: "smtp.example.org",
  INBOX_SMTP_USER: "shop@example.org",
  INBOX_SMTP_PASSWORD: "secret",
  INBOX_SMTP_FROM: "shop@example.org",
}

const CUSTOMER = "kunde@example.org"

const original = { ...process.env }

/** The rows `query.graph` and the modules serve, reset for every test. */
let order: Record<string, any>
let payment: Record<string, any>
let parcel: Record<string, any>

const mail = { send: jest.fn(), close: jest.fn() }
const logger = { info: jest.fn(), error: jest.fn() }

const merge = (row: Record<string, any>, change: { metadata: object }) => {
  row.metadata = { ...row.metadata, ...change.metadata }
}

const container = {
  resolve: (key: string) =>
    ({
      logger,
      query: {
        graph: async ({ entity }: { entity: string }) => ({
          data: [{ order, payment, fulfillment: parcel }[entity]],
        }),
      },
      order: {
        retrieveOrder: async () => order,
        updateOrders: async (_id: string, change: any) => merge(order, change),
      },
      fulfillment: {
        updateFulfillment: async (_id: string, change: any) => merge(parcel, change),
      },
    })[key],
}

const run = (handler: Function, name: string, data: object) =>
  handler({ event: { name, data }, container })

const confirm = () => run(orderConfirmation, "order.placed", { id: "order_1" })
const capture = () => run(paymentReceived, "payment.captured", { id: "pay_1" })
const ship = (extra = {}) =>
  run(shipping, "shipment.created", { id: "ful_1", ...extra })
const alert = (name: string) => run(orderAlert, name, { id: "order_1" })

const sent = () => mail.send.mock.calls.map(([message]) => message)

beforeEach(() => {
  Object.assign(process.env, ENV)
  jest.mocked(createMailSender).mockResolvedValue(mail)
  mail.send.mockResolvedValue({ accepted: 1 })

  order = {
    id: "order_1",
    display_id: 7,
    created_at: "2026-12-31T09:00:00.000Z",
    email: CUSTOMER,
    currency_code: "eur",
    metadata: { bank_reference: "PE-STORED" },
    total: 109.8,
    item_subtotal: 99.8,
    shipping_total: 10,
    item_total: 99.8,
    items: [
      { id: "line_1", product_title: "BPC-157", variant_title: "10 mg", quantity: 2, total: 99.8 },
      { id: "line_2", product_title: "Semax", variant_title: "5 mg", quantity: 1, total: 44.9 },
    ],
  }
  payment = {
    amount: 109.8,
    currency_code: "eur",
    payment_collection: { status: "completed", order },
  }
  parcel = {
    metadata: null,
    items: [{ title: "10 mg", quantity: 2, line_item_id: "line_1" }],
    labels: [{ tracking_number: "123", tracking_url: "https://example.org/123" }],
    order,
  }
})

afterEach(() => {
  process.env = { ...original }
  jest.clearAllMocks()
})

describe.each([
  ["confirmation", confirm, () => order.metadata.confirmation_email_sent_at],
  ["payment", capture, () => order.metadata.payment_email_sent_at],
  ["shipping", ship, () => parcel.metadata?.shipping_email_sent_at],
])("the %s email", (_name, trigger, marker) => {
  it("reaches the customer once, however often the event arrives", async () => {
    await trigger()
    await trigger()

    expect(sent()).toHaveLength(1)
    expect(sent()[0].to).toBe(CUSTOMER)
    expect(marker()).toEqual(expect.any(String))
  })

  it("stays unmarked when the mail server refuses it, so it can be sent later", async () => {
    mail.send.mockRejectedValueOnce(
      Object.assign(new Error(`550 no such user ${CUSTOMER}`), { responseCode: 550 }),
    )
    await trigger()

    expect(marker()).toBeUndefined()
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining("rejected"))

    await trigger()
    expect(marker()).toEqual(expect.any(String))
  })

  it("is not sent while customer emails are switched off", async () => {
    delete process.env.ORDER_EMAIL_ENABLED
    await trigger()

    expect(createMailSender).not.toHaveBeenCalled()
  })

  it("is not sent, and says why, when the mailbox is not configured", async () => {
    delete process.env.INBOX_SMTP_ENABLED
    await trigger()

    expect(createMailSender).not.toHaveBeenCalled()
    expect(marker()).toBeUndefined()
    expect(logger.error).toHaveBeenCalledWith(
      expect.stringContaining("INBOX_SMTP_DISABLED"),
    )
  })

  it("puts no address in the log and always hangs up", async () => {
    mail.send.mockRejectedValueOnce(new Error(`refused for ${CUSTOMER}`))
    await trigger()
    await trigger()

    const logged = [...logger.info.mock.calls, ...logger.error.mock.calls].flat()
    expect(logged.join("\n")).not.toContain(CUSTOMER)
    expect(mail.close).toHaveBeenCalledTimes(2)
  })
})

describe("the payment email", () => {
  it("waits until the full amount is in", async () => {
    payment.payment_collection.status = "partially_captured"
    await capture()

    expect(sent()).toEqual([])
  })

  it("keeps what other emails wrote on the order", async () => {
    await capture()

    expect(order.metadata.bank_reference).toBe("PE-STORED")
  })
})

describe("the shipping email", () => {
  it("lists what is in this parcel, by product name, with its tracking data", async () => {
    await ship()

    const { text } = sent()[0]
    expect(text).toContain("2x BPC-157 (10 mg)")
    expect(text).not.toContain("Semax")
    expect(text).toContain("Sendungsnummer: 123")
    expect(text).toContain("https://example.org/123")
  })

  it("respects the notification switch in the admin", async () => {
    await ship({ no_notification: true })

    expect(sent()).toEqual([])
    expect(parcel.metadata).toBeNull()
  })
})

describe("the owner's alert", () => {
  it("goes to the configured address for a new order and a reported transfer", async () => {
    await alert("order.placed")
    await alert("order.transfer_reported")

    expect(sent().map(({ to, subject }) => [to, subject.split(" — ")[0]])).toEqual([
      ["owner@example.org", "New order #7"],
      ["owner@example.org", "Transfer reported for order #7"],
    ])
  })

  it("carries no customer data", async () => {
    await alert("order.placed")
    await alert("order.transfer_reported")

    expect(JSON.stringify(sent())).not.toContain(CUSTOMER)
  })

  it("says that the customer left a note, but not what it says", async () => {
    await alert("order.placed")
    order.metadata.order_note = "Hintereingang benutzen"
    await alert("order.placed")

    const [without, withNote] = sent().map(({ text }) => text)
    expect(without).not.toMatch(/note/)
    expect(withNote).toMatch(/left a note.*order_note/)
    expect(withNote).not.toContain("Hintereingang")
  })

  it("is off without an address, whether or not customers get emails", async () => {
    delete process.env.ORDER_ALERT_EMAIL
    await alert("order.placed")

    expect(createMailSender).not.toHaveBeenCalled()
  })

  it("does not depend on customer emails being on", async () => {
    delete process.env.ORDER_EMAIL_ENABLED
    await alert("order.placed")

    expect(sent()).toHaveLength(1)
  })
})
