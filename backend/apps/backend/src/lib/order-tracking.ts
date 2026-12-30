export type Tracking = { number: string | null; url: string | null }

/**
 * A parcel's tracking data as a customer may see it.
 *
 * Both fields are free text in the admin, and its form stores `#` for a link
 * left empty. Only a web address counts as a link, because the order lookup
 * renders it as an `href`.
 */
export function customerTracking(
  labels:
    | Array<{ tracking_number?: string | null; tracking_url?: string | null } | null>
    | null
    | undefined,
): Tracking[] {
  return (labels ?? [])
    .map((label) => {
      const url = label?.tracking_url?.trim() ?? ""
      return {
        number: label?.tracking_number?.trim() || null,
        url: /^https?:\/\//i.test(url) ? url : null,
      }
    })
    .filter(({ number, url }) => number || url)
}
