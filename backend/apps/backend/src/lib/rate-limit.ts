import type {
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"

const WINDOW_MS = 10 * 60 * 1000
const MAX_REQUESTS = 20

/** Requests per client in the current window. In memory: Medusa runs as one process. */
const requests = new Map<string, number>()
let windowStart = 0

/**
 * An IPv6 connection comes with a whole /64 network, so a client could use a new
 * address for every request. Only the network part counts. An IPv4 address has
 * no colon and stays as it is.
 */
function clientKey(ip: string): string {
  return ip.split("::")[0].split(":").slice(0, 4).join(":")
}

/**
 * Stops one client from trying out order numbers and email addresses in bulk.
 *
 * All routes that use this share one count. `req.ip` is the address Caddy saw,
 * not one the client claims: Medusa trusts exactly one proxy.
 */
export function limitRequests(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction,
) {
  const now = Date.now()
  if (now - windowStart >= WINDOW_MS) {
    requests.clear()
    windowStart = now
  }

  const client = clientKey(req.ip ?? "")
  const count = (requests.get(client) ?? 0) + 1
  requests.set(client, count)
  if (count <= MAX_REQUESTS) return next()

  res.status(429).json({
    message: "Zu viele Anfragen. Bitte versuchen Sie es in einigen Minuten erneut.",
  })
}
