/**
 * Tells the owner that the database backup failed. Started by
 * `deploy/peptides-backup-failed.service`.
 *
 * Run with plain Node, not `medusa exec`: that needs the database, which may be
 * the reason the backup failed.
 */

import { orderAlertAddress } from "../lib/order-email/config"
import { sendOrderMail } from "../lib/order-email/send"

async function main() {
  const to = orderAlertAddress()
  if (!to) {
    console.error("ORDER_ALERT_EMAIL is not set, so nobody was told.")
    return false
  }

  return sendOrderMail(console, {
    label: "Failed backup alert",
    id: `backup-failed-${Date.now()}`,
    to,
    subject: "The shop's database backup failed",
    text: [
      "The latest backup of the shop's database failed. Earlier backups are still",
      "there, and the shop itself is not changed by this.",
      "",
      "Orders and customers added since the last good backup exist only in the live",
      "database, so please look at it today. On the server, as root:",
      "",
      "  journalctl -u peptides-backup -n 50   (why it failed)",
      "  systemctl start peptides-backup       (try again)",
    ].join("\n"),
  })
}

void main().then((sent) => {
  if (!sent) process.exitCode = 1
})
