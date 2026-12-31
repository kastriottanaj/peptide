/**
 * The order emails, as text.
 *
 * Pure: an order shape in, a subject and a plain-text body out. No Medusa
 * imports, no environment reads, no clock — so the unit tests pin the exact
 * wording a customer receives rather than approximating it.
 *
 * ## What these messages may and may not say
 *
 * The confirmation is the only written record of a bank-transfer order, so it
 * must carry everything needed to pay: what was bought, what it costs, where the
 * money goes, until when, and which reference matches it to the order. The other
 * two report one thing that has happened: the money arrived, or a parcel was sent.
 *
 * None may carry anything else. No delivery estimate, no dispatch time, no
 * response time, no "we will be in touch" — the same rule
 * `operational-claims.test.ts` enforces across the storefront, for the same
 * reason: nothing in this system establishes any of them, and an email is the
 * one artefact a customer keeps and quotes back.
 *
 * The alerts at the end go to the owner. They are in English like the rest of
 * the admin, and carry no customer data: the address may be a private mailbox.
 */

import type { Tracking } from "../order-tracking"

export type OrderLine = {
  title: string
  /** Pack size, e.g. `10 mg`. Optional — a line without one still renders. */
  variantTitle?: string | null
  quantity: number
  /** Line total in minor units, as Medusa stores it. */
  total: number
}

/** Days a customer has to pay. The same as in the storefront's `lib/pricing.ts`. */
const PAYMENT_TERM_DAYS = 7

export type OrderEmailInput = {
  displayId: number
  orderedAt: Date
  /** Derived from `display_id`, never read from stored metadata. */
  reference: string
  currencyCode: string
  lines: OrderLine[]
  /** The goods before the discount. */
  itemSubtotal: number
  /** The goods after the discount. */
  itemTotal: number
  shippingTotal: number
  total: number
  bank: {
    accountHolder: string
    iban: string
    bic: string
    bankName: string
  }
  /** Origin without a trailing slash, for the lookup link. */
  siteUrl: string
}

export type RenderedEmail = {
  subject: string
  text: string
}

/**
 * German money formatting, matching the storefront's
 * `Intl.NumberFormat("de-DE", { style: "currency" })` output so the figure in
 * the email and the figure on the page are never formatted differently.
 */
export function formatMoney(amount: number, currencyCode: string): string {
  return new Intl.NumberFormat("de-DE", {
    style: "currency",
    currency: currencyCode.toUpperCase(),
  }).format(amount)
}

const CENTS = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 2,
  useGrouping: false,
})

/**
 * What was taken off the goods. The same definition as `goodsDiscount()` in the
 * storefront's `lib/pricing.ts`, which explains it.
 */
function goodsDiscount(subtotal: number, afterDiscount: number): number {
  return Number(CENTS.format(subtotal)) - Number(CENTS.format(afterDiscount))
}

/** `7. Januar 2027`, the date the order pages show as well. */
function paymentDeadline(orderedAt: Date): string {
  const day = 24 * 60 * 60 * 1000
  return new Intl.DateTimeFormat("de-DE", {
    dateStyle: "long",
    timeZone: "Europe/Berlin",
  }).format(new Date(orderedAt.getTime() + PAYMENT_TERM_DAYS * day))
}

function line(label: string, value: string): string {
  return `${label}: ${value}`
}

function itemText(item: Omit<OrderLine, "total">): string {
  const name = item.variantTitle
    ? `${item.title} (${item.variantTitle})`
    : item.title
  return `  ${item.quantity}x ${name}`
}

export function renderOrderEmail(input: OrderEmailInput): RenderedEmail {
  const money = (amount: number) => formatMoney(amount, input.currencyCode)

  const items = input.lines.map(
    (item) => `${itemText(item)} — ${money(item.total)}`,
  )

  const discount = goodsDiscount(input.itemSubtotal, input.itemTotal)
  const totals = [
    line("Zwischensumme", money(input.itemSubtotal)),
    // Only shown when there is one: a "Rabatt: 0,00 €" row invites the reader to
    // wonder what they missed.
    ...(discount > 0 ? [line("Rabatt", `− ${money(discount)}`)] : []),
    line("Versand", money(input.shippingTotal)),
    line("Gesamt", money(input.total)),
  ]

  const text = [
    `Vielen Dank für Ihre Bestellung Nr. ${input.displayId}.`,
    "",
    "Diese E-Mail ist Ihre Bestellbestätigung und enthält alle Angaben, die Sie",
    "für die Überweisung benötigen. Bitte bewahren Sie sie auf.",
    "",
    "IHRE ARTIKEL",
    ...items,
    "",
    ...totals,
    "",
    "ÜBERWEISUNG",
    line("Empfänger", input.bank.accountHolder),
    line("IBAN", input.bank.iban),
    line("BIC", input.bank.bic),
    line("Bank", input.bank.bankName),
    line("Betrag", money(input.total)),
    line("Zahlbar bis", paymentDeadline(input.orderedAt)),
    line("Verwendungszweck", input.reference),
    "",
    "Bitte geben Sie den Verwendungszweck exakt so an. Daran ordnen wir Ihre",
    "Zahlung Ihrer Bestellung zu. Der Versand erfolgt nach Zahlungseingang.",
    "",
    `Ihre Bestelldaten können Sie jederzeit unter ${input.siteUrl}/bestellung/suchen/`,
    "mit Bestellnummer und E-Mail-Adresse erneut aufrufen.",
    "",
    "Diese Bestellung erfolgt ausschließlich zu Forschungs-, Analyse- und",
    "Laborzwecken.",
    "",
    "Peptide Einkaufen",
    `${input.siteUrl}/`,
  ].join("\n")

  return {
    subject: `Ihre Bestellung Nr. ${input.displayId} — Verwendungszweck ${input.reference}`,
    text,
  }
}

/** How the emails after the confirmation end. */
function statusNote(siteUrl: string): string[] {
  return [
    `Den Stand Ihrer Bestellung können Sie jederzeit unter ${siteUrl}/bestellung/suchen/`,
    "mit Bestellnummer und E-Mail-Adresse abrufen.",
    "",
    "Peptide Einkaufen",
    `${siteUrl}/`,
  ]
}

export function renderPaymentEmail(input: {
  displayId: number
  reference: string
  currencyCode: string
  amount: number
  siteUrl: string
}): RenderedEmail {
  return {
    subject: `Zahlung eingegangen — Bestellung Nr. ${input.displayId}`,
    text: [
      `Ihre Zahlung zur Bestellung Nr. ${input.displayId} ist eingegangen. Vielen Dank.`,
      "",
      line("Betrag", formatMoney(input.amount, input.currencyCode)),
      line("Verwendungszweck", input.reference),
      "",
      "Ihre Bestellung ist damit vollständig bezahlt. Bitte überweisen Sie nicht",
      "erneut.",
      "",
      ...statusNote(input.siteUrl),
    ].join("\n"),
  }
}

export function renderShippingEmail(input: {
  displayId: number
  /** What this parcel contains, which may be only part of the order. */
  lines: Array<Omit<OrderLine, "total">>
  tracking: Tracking[]
  siteUrl: string
}): RenderedEmail {
  const tracking = input.tracking.flatMap(({ number, url }) => [
    ...(number ? [line("Sendungsnummer", number)] : []),
    ...(url ? [url] : []),
  ])

  return {
    subject: `Versandbestätigung — Bestellung Nr. ${input.displayId}`,
    text: [
      `Zu Ihrer Bestellung Nr. ${input.displayId} wurde eine Sendung verschickt.`,
      "",
      "INHALT DER SENDUNG",
      ...input.lines.map(itemText),
      "",
      ...(tracking.length ? ["SENDUNGSVERFOLGUNG", ...tracking, ""] : []),
      ...statusNote(input.siteUrl),
    ].join("\n"),
  }
}

export type OrderAlertInput = {
  displayId: number
  reference: string
  currencyCode: string
  total: number
  adminUrl: string
}

/**
 * Says that the customer left a note, because the admin shows it only after a click.
 * Never what it says: that is customer data.
 */
export function renderOrderAlert(
  input: OrderAlertInput & { hasNote: boolean },
): RenderedEmail {
  const total = formatMoney(input.total, input.currencyCode)

  return {
    subject: `New order #${input.displayId} — ${total}`,
    text: [
      `Order #${input.displayId} was placed.`,
      "",
      line("Total", total),
      line("Payment reference", input.reference),
      "",
      ...(input.hasNote
        ? ["The customer left a note: in the admin under Metadata, as order_note.", ""]
        : []),
      input.adminUrl,
    ].join("\n"),
  }
}

export function renderTransferAlert(input: OrderAlertInput): RenderedEmail {
  return {
    subject: `Transfer reported for order #${input.displayId} — ${input.reference}`,
    text: [
      `The customer says they have transferred the money for order #${input.displayId}.`,
      "",
      line("Total", formatMoney(input.total, input.currencyCode)),
      line("Payment reference", input.reference),
      "",
      "This is not a payment yet. Once the money is in the bank account, capture the",
      "payment in the admin: that is what confirms it to the customer.",
      "",
      input.adminUrl,
    ].join("\n"),
  }
}
