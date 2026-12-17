/** Server-only Kakao Pay client. Supports both the Open API (SECRET_KEY) and the legacy admin-key API. */

export interface KakaoPayConfig {
    secretKey: string
    cid: string
}

export function getKakaoPayConfig(): KakaoPayConfig | null {
    const secretKey = process.env.KAKAO_PAY_SECRET_KEY || process.env.KAKAO_PAY_ADMIN_KEY
    if (!secretKey) return null
    return { secretKey, cid: process.env.KAKAO_PAY_CID || 'TC0ONETIME' }
}

/** Mock payments are a development convenience and can never run in production. */
export function isMockPaymentAllowed(): boolean {
    return process.env.NODE_ENV !== 'production' && !getKakaoPayConfig()
}

function endpoint(config: KakaoPayConfig, action: 'ready' | 'approve') {
    const isOpenApiKey =
        config.secretKey.startsWith('DEV') || config.secretKey.startsWith('PRD') || config.secretKey.length > 32
    return isOpenApiKey
        ? { url: `https://open-api.kakaopay.com/online/v1/payment/${action}`, authorization: `SECRET_KEY ${config.secretKey}` }
        : { url: `https://kapi.kakao.com/v1/payment/${action}`, authorization: `KakaoAK ${config.secretKey}` }
}

export async function kakaoPayRequest(
    config: KakaoPayConfig,
    action: 'ready' | 'approve',
    body: Record<string, unknown>
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
    const { url, authorization } = endpoint(config, action)
    const response = await fetch(url, {
        method: 'POST',
        headers: { Authorization: authorization, 'Content-Type': 'application/json' },
        body: JSON.stringify({ cid: config.cid, ...body }),
    })
    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>
    return { ok: response.ok, status: response.status, data }
}
