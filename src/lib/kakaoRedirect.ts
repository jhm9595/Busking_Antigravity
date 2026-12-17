import { getAppUrl, toSafeReturnPath } from '@/lib/app-url'

/**
 * Builds the URL the browser is sent to after a payment step.
 * `returnPath` is reduced to a same-origin path, so a crafted value can never
 * turn the payment flow into an open redirect.
 */
export function buildPaymentReturnUrl(
  returnPath: string | null | undefined,
  params: Record<string, string | number | undefined>
) {
  const target = new URL(toSafeReturnPath(returnPath), getAppUrl())

  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined) return
    target.searchParams.set(key, String(value))
  })

  return target.toString()
}
