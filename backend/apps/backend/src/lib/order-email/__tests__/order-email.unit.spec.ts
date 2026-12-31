/**
 * The settings and texts of the order emails.
 *
 * Two things are worth pinning here, and they pull against each other:
 *
 *  1. **Each message carries what it is for.** The confirmation is the only
 *     written record of a bank-transfer order, so a missing IBAN or reference is
 *     not a cosmetic defect — the customer cannot pay, or pays unmatched.
 *  2. **It carries nothing else.** No delivery estimate, no dispatch time, no
 *     response-time promise. `operational-claims.test.ts` enforces this across
 *     the storefront; an email is worse than a page, because the customer keeps
 *     it and quotes it back.
 */

import { customerTracking } from "../../order-tracking"
import {
  adminOrderUrl,
  orderAlertAddress,
  orderEmailEnabled,
  resolveBankDetails,
  siteUrl,
} from "../config"
import {
  formatMoney,
  renderOrderAlert,
  renderOrderEmail,
  renderPaymentEmail,
  renderShippingEmail,
  renderTransferAlert,
  type OrderEmailInput,
} from "../render"

const KEYS = [
  "ORDER_EMAIL_ENABLED",
  "ORDER_ALERT_EMAIL",
  "PUBLIC_MEDUSA_BACKEND_URL",
  "PUBLIC_BANK_ACCOUNT_HOLDER",
  "PUBLIC_BANK_IBAN",
  "PUBLIC_BANK_BIC",
  "PUBLIC_BANK_NAME",
  "PUBLIC_SITE_URL",
]

const saved: Record<string, string | undefined> = {}

beforeEach(() => {
  for (const key of KEYS) {
    saved[key] = process.env[key]
    delete process.env[key]
  }
})

afterEach(() => {
  for (const key of KEYS) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
})

/* ------------------------------------------------------------ the switch -- */

describe("orderEmailEnabled", () => {
  it("is off when unset", () => {
    expect(orderEmailEnabled()).toBe(false)
  })

  it("is on only for the exact string true", () => {
    for (const value of ["false", "1", "yes", "TRUE ", "", " "]) {
      process.env.ORDER_EMAIL_ENABLED = value
      expect(orderEmailEnabled()).toBe(value.trim().toLowerCase() === "true")
    }
    process.env.ORDER_EMAIL_ENABLED = "true"
    expect(orderEmailEnabled()).toBe(true)
  })

  it("does NOT follow INBOX_SMTP_ENABLED", () => {
    // The whole point of a separate variable: a mailbox configured to answer
    // support threads must not start mailing every customer who checks out.
    process.env.INBOX_SMTP_ENABLED = "true"
    expect(orderEmailEnabled()).toBe(false)
    delete process.env.INBOX_SMTP_ENABLED
  })
})

describe("orderAlertAddress", () => {
  it("is null until an address is set", () => {
    expect(orderAlertAddress()).toBeNull()
    process.env.ORDER_ALERT_EMAIL = " "
    expect(orderAlertAddress()).toBeNull()
    process.env.ORDER_ALERT_EMAIL = "owner@example.org"
    expect(orderAlertAddress()).toBe("owner@example.org")
  })
})

describe("adminOrderUrl", () => {
  it("points at the configured backend, and at production by default", () => {
    expect(adminOrderUrl("order_1")).toBe(
      "https://api.peptideeinkaufen.de/app/orders/order_1",
    )
    process.env.PUBLIC_MEDUSA_BACKEND_URL = "http://localhost:9000/"
    expect(adminOrderUrl("order_1")).toBe("http://localhost:9000/app/orders/order_1")
  })
})

/* ------------------------------------------------------ the bank details -- */

function configureBank(overrides: Record<string, string> = {}) {
  process.env.PUBLIC_BANK_ACCOUNT_HOLDER = "Muster Handels GmbH"
  process.env.PUBLIC_BANK_IBAN = "DE02120300000000202051"
  process.env.PUBLIC_BANK_BIC = "BYLADEM1001"
  process.env.PUBLIC_BANK_NAME = "Musterbank"
  Object.assign(process.env, overrides)
}

describe("resolveBankDetails", () => {
  it("resolves when all four are configured", () => {
    configureBank()
    const result = resolveBankDetails()
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.details.iban).toBe("DE02120300000000202051")
  })

  it("reports every missing field rather than only the first", () => {
    const result = resolveBankDetails()
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.missing).toHaveLength(4)
  })

  it("treats PLATZHALTER as missing", () => {
    // The failure this exists for: the storefront shows a warning for a
    // placeholder IBAN, but an email has no warning — it just reads as an
    // instruction to send money somewhere that does not exist.
    configureBank({ PUBLIC_BANK_IBAN: "PLATZHALTER" })
    const result = resolveBankDetails()
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.missing).toEqual(["PUBLIC_BANK_IBAN"])
  })

  it("rejects a single unfilled field even when the rest are real", () => {
    configureBank({ PUBLIC_BANK_BIC: "   " })
    expect(resolveBankDetails().ok).toBe(false)
  })
})

describe("siteUrl", () => {
  it("falls back to production rather than localhost", () => {
    expect(siteUrl()).toBe("https://peptideeinkaufen.de")
  })

  it("strips a trailing slash so links do not double up", () => {
    process.env.PUBLIC_SITE_URL = "https://example.test/"
    expect(siteUrl()).toBe("https://example.test")
  })
})

/* ------------------------------------------------------------ the message -- */

const INPUT: OrderEmailInput = {
  displayId: 42,
  orderedAt: new Date("2026-12-31T09:00:00Z"),
  reference: "PE-Y4KZFA",
  currencyCode: "eur",
  lines: [
    { title: "BPC-157", variantTitle: "10 mg", quantity: 2, total: 99.8 },
    { title: "Semax", variantTitle: null, quantity: 1, total: 44.9 },
  ],
  itemSubtotal: 144.7,
  itemTotal: 144.7,
  shippingTotal: 10,
  total: 154.7,
  bank: {
    accountHolder: "Muster Handels GmbH",
    iban: "DE02120300000000202051",
    bic: "BYLADEM1001",
    bankName: "Musterbank",
  },
  siteUrl: "https://peptideeinkaufen.de",
}

describe("renderOrderEmail", () => {
  it("puts the reference in the subject, where it survives a truncated preview", () => {
    const { subject } = renderOrderEmail(INPUT)
    expect(subject).toContain("PE-Y4KZFA")
    expect(subject).toContain("42")
  })

  it("carries everything the customer needs to pay", () => {
    const { text } = renderOrderEmail(INPUT)
    for (const required of [
      "Muster Handels GmbH",
      "DE02120300000000202051",
      "BYLADEM1001",
      "Musterbank",
      "PE-Y4KZFA",
      "154,70",
    ]) {
      expect(text).toContain(required)
    }
  })

  it("names the day the money is due, seven days on, in German time", () => {
    expect(renderOrderEmail(INPUT).text).toContain("Zahlbar bis: 7. Januar 2027")
    // Already the next day in Germany.
    const late = { ...INPUT, orderedAt: new Date("2026-12-31T23:30:00Z") }
    expect(renderOrderEmail(late).text).toContain("Zahlbar bis: 8. Januar 2027")
  })

  it("lists each line with quantity, pack size and line total", () => {
    const { text } = renderOrderEmail(INPUT)
    expect(text).toContain("2x BPC-157 (10 mg)")
    // A line without a pack size still renders, without empty parentheses.
    expect(text).toContain("1x Semax —")
    expect(text).not.toContain("Semax ()")
  })

  it("omits the discount row when there is no discount", () => {
    const { text } = renderOrderEmail(INPUT)
    expect(text).not.toContain("Rabatt")
  })

  it("shows the discount when there is one", () => {
    // 5 × 29,90 € with 7 % off leaves half a cent. The rows still have to add up.
    const { text } = renderOrderEmail({
      ...INPUT,
      itemSubtotal: 149.5,
      itemTotal: 139.035,
      total: 149.035,
    })
    expect(text).toMatch(/Zwischensumme: 149,50/)
    expect(text).toMatch(/Rabatt: − 10,46/)
    expect(text).toMatch(/Versand: 10,00/)
    expect(text).toMatch(/Gesamt: 149,04/)
  })

  it("formats money the way the storefront does", () => {
    // Same locale and style as Intl.NumberFormat("de-DE", …) on the pages, so
    // the figure in the inbox matches the figure on the confirmation page.
    expect(formatMoney(154.7, "eur")).toMatch(/154,70/);
    expect(formatMoney(154.7, "eur")).toMatch(/€/);
  })
})

const PAYMENT = {
  displayId: 42,
  reference: "PE-Y4KZFA",
  currencyCode: "eur",
  amount: 154.7,
  siteUrl: "https://peptideeinkaufen.de",
}

const PARCEL = {
  displayId: 42,
  lines: [{ title: "BPC-157", variantTitle: "10 mg", quantity: 2 }],
  tracking: [],
  siteUrl: "https://peptideeinkaufen.de",
}

describe("renderPaymentEmail", () => {
  it("names the order, the amount and the reference, and asks for nothing more", () => {
    const { subject, text } = renderPaymentEmail(PAYMENT)
    expect(subject).toBe("Zahlung eingegangen — Bestellung Nr. 42")
    expect(text).toContain("154,70")
    expect(text).toContain("PE-Y4KZFA")
    expect(text).toContain("vollständig bezahlt")
    // Nothing a customer could pay a second time with.
    expect(text).not.toMatch(/IBAN|BIC/)
  })
})

describe("renderShippingEmail", () => {
  it("lists the contents and no tracking section when nothing was entered", () => {
    const { subject, text } = renderShippingEmail(PARCEL)
    expect(subject).toBe("Versandbestätigung — Bestellung Nr. 42")
    expect(text).toContain("2x BPC-157 (10 mg)")
    expect(text).not.toMatch(/sendungsnummer|sendungsverfolgung/i)
  })

  it("gives every tracking number and link that was entered", () => {
    const { text } = renderShippingEmail({
      ...PARCEL,
      tracking: [
        { number: "123", url: "https://example.org/123" },
        { number: "456", url: null },
      ],
    })
    expect(text).toContain("Sendungsnummer: 123\nhttps://example.org/123\nSendungsnummer: 456")
  })
})

describe("customerTracking", () => {
  it("drops the `#` the admin form stores for an empty link", () => {
    expect(customerTracking([{ tracking_number: "123", tracking_url: "#" }])).toEqual([
      { number: "123", url: null },
    ])
  })

  it("accepts only a web address as a link", () => {
    expect(
      customerTracking([{ tracking_number: "1", tracking_url: "javascript:alert(1)" }]),
    ).toEqual([{ number: "1", url: null }])
  })

  it("leaves out a label with nothing to show", () => {
    expect(customerTracking([{ tracking_number: " ", tracking_url: "#" }])).toEqual([])
    expect(customerTracking(null)).toEqual([])
  })
})

describe.each([
  ["confirmation", () => renderOrderEmail(INPUT)],
  ["payment", () => renderPaymentEmail(PAYMENT)],
  ["shipping", () => renderShippingEmail(PARCEL)],
])("the %s email", (_name, render) => {
  it("points at the lookup page, so a lost email is recoverable", () => {
    expect(render().text).toContain("https://peptideeinkaufen.de/bestellung/suchen/")
  })

  it("makes no claim the shop cannot keep", () => {
    const { text } = render()
    // The same families operational-claims.test.ts bans on the storefront.
    expect(text).not.toMatch(/werktage?n?\s+(nach|ab)/i)
    expect(text).not.toMatch(/(zustellung|lieferung|versand)\s+(in|innerhalb|binnen)\s+\d/i)
    expect(text).not.toMatch(/wir\s+melden\s+uns/i)
    expect(text).not.toMatch(/innerhalb von \d+\s*(stunden|tagen)/i)
    expect(text).not.toMatch(/garantie/i)
  })
})

describe("the owner's alerts", () => {
  const ALERT = {
    displayId: 42,
    reference: "PE-Y4KZFA",
    currencyCode: "eur",
    total: 154.7,
    adminUrl: "https://api.peptideeinkaufen.de/app/orders/order_1",
    hasNote: false,
  }

  it.each([
    ["new order", renderOrderAlert],
    ["reported transfer", renderTransferAlert],
  ])("%s: names the order, amount and reference, and links to it", (_name, render) => {
    const { subject, text } = render(ALERT)
    expect(subject).toContain("#42")
    for (const required of ["154,70", "PE-Y4KZFA", ALERT.adminUrl]) {
      expect(text).toContain(required)
    }
  })

  it("does not present a reported transfer as a payment", () => {
    expect(renderTransferAlert(ALERT).text).toContain("This is not a payment yet.")
  })
})
