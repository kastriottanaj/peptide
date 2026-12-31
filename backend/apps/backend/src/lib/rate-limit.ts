import type {
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"

const WINDOW_MS = 10 * 60 * 1000

/**
 * An IPv6 connection comes with a whole /64 network, so a client could use a new
 * address for every request. Only the network part counts. An IPv4 address has
 * no colon and stays as it is.
 */
function clientKey(ip: string): string {
  return ip.split("::")[0].split(":").slice(0, 4).join(":")
}

/**
 * Lets one client through `maxRequests` times per window. All routes that use
 * the same limit share one count. It is kept in memory: Medusa runs as one
 * process.
 *
 * `req.ip` is the address Caddy saw, not one the client claims: Medusa trusts
 * exactly one proxy.
 */
function limitPerClient(maxRequests: number, message: string) {
  const requests = new Map<string, number>()
  let windowStart = 0

  return (
    req: MedusaRequest,
    res: MedusaResponse,
    next: MedusaNextFunction,
  ) => {
    const now = Date.now()
    if (now - windowStart >= WINDOW_MS) {
      requests.clear()
      windowStart = now
    }

    const client = clientKey(req.ip ?? "")
    const count = (requests.get(client) ?? 0) + 1
    requests.set(client, count)
    if (count <= maxRequests) return next()

    res.status(429).json({ message })
  }
}

/** Stops one client from trying out order numbers and email addresses in bulk. */
export const limitRequests = limitPerClient(
  20,
  "Zu viele Anfragen. Bitte versuchen Sie es in einigen Minuten erneut.",
)

/**
 * Stops one client from trying out admin passwords in bulk. English, because the
 * dashboard shows the message on its login page.
 */
export const limitSignIns = limitPerClient(
  10,
  "Too many sign-in attempts. Please try again in ten minutes.",
)
