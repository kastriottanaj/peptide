import { classifySendFailure, isInboxError } from "../inbox/errors"
import { requireSendingEnabled } from "../inbox/reply"
// Importing this does not load a mail library: `smtp.ts` imports nodemailer
// lazily inside `createMailSender`, so a backend that never sends never pays
// for one. `reply.ts` likewise takes only types from it.
import { createMailSender, type MailSender } from "../inbox/smtp"

export type OrderMail = {
  /** Which email for which order, for the log. Never an address. */
  label: string
  /** Becomes the Message-ID, so it must be unique per message. */
  id: string
  to: string
  subject: string
  text: string
}

/**
 * Hands one finished order email to the mail server.
 *
 * Reuses the inbox transport, and with it a posture already settled there: TLS
 * verification non-negotiable, no attachments, no HTML, no file or URL access,
 * and no SMTP conversation in the logs.
 *
 * Returns whether the server accepted the message, and never throws: the order,
 * payment or shipment it reports has already happened, and a failed email must
 * not look as if that had failed. Callers write their "sent" marker only after
 * `true`, so an email that failed stays visibly unsent.
 */
export async function sendOrderMail(
  logger: { info(message: string): void; error(message: string): void },
  { label, id, to, subject, text }: OrderMail,
): Promise<boolean> {
  let sender: MailSender | undefined

  try {
    sender = await createMailSender(requireSendingEnabled())
    await sender.send({
      to,
      subject,
      text,
      messageId: `<${id}@peptideeinkaufen.de>`,
    })
  } catch (error) {
    // A fixed label, not the error itself: a mail server's reply names the
    // account and often quotes the message.
    const reason = isInboxError(error) ? error.code : classifySendFailure(error)
    logger.error(`${label} not sent (${reason}).`)
    return false
  } finally {
    await sender?.close()
  }

  logger.info(`${label} sent.`)
  return true
}
