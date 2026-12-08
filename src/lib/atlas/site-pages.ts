/** Pages of an event site worth reading, by what they usually hold. Order is priority. */
const KINDS: { kind: string; pattern: RegExp }[] = [
    { kind: 'sponsor', pattern: /sponsor|exhibit|prospectus|partner|booth/i },
    { kind: 'dates', pattern: /key[-_ ]?dates|deadline|important[-_ ]?dates|call[-_ ]?for|cfp|speak[-_ ]?at|submit/i },
    { kind: 'register', pattern: /regist|ticket|pricing|prices|\bpass(es)?\b|attend/i },
    { kind: 'hotel', pattern: /hotel|housing|accommodation|lodging|room[-_ ]?block/i },
    { kind: 'venue', pattern: /venue|travel|location|getting[-_ ]?there/i },
    { kind: 'agenda', pattern: /agenda|program|schedule|speakers?/i },
    { kind: 'about', pattern: /about|faq|overview/i },
]
const SKIP = /\.(pdf|jpe?g|png|gif|webp|svg|zip|docx?|xlsx?|pptx?|mp4|ics)(\?|#|$)|^(mailto|tel|javascript):|\/(login|signin|cart|checkout|privacy|terms|cookie)/i

function decode(text: string) {
    return text.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&nbsp;|&#160;/g, ' ').replace(/\s+/g, ' ').trim()
}

/**
 * Same-site links from a home page, at most one per kind and `max` in total, never the page itself.
 * Kinds are judged by both the address and the link text.
 */
export function pickSitePages(html: string, base: string, max = 6): { url: string; kind: string }[] {
    let origin: URL
    try { origin = new URL(base) } catch { return [] }
    const host = origin.hostname.replace(/^www\./, '')
    const seen = new Set([origin.href.replace(/#.*$/, '').replace(/\/$/, '')])
    const candidates: { url: string; text: string }[] = []
    for (const m of html.matchAll(/<a\b[^>]*?href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
        const href = m[1].trim()
        if (!href || href.startsWith('#') || SKIP.test(href)) continue
        let url: URL
        try { url = new URL(href.replace(/&amp;/g, '&'), origin) } catch { continue }
        if (!/^https?:$/.test(url.protocol) || url.hostname.replace(/^www\./, '') !== host) continue
        url.hash = ''
        const key = url.href.replace(/\/$/, '')
        if (seen.has(key) || SKIP.test(url.pathname)) continue
        seen.add(key)
        candidates.push({ url: url.href, text: decode(m[2]).slice(0, 120) })
    }
    const picked: { url: string; kind: string }[] = []
    for (const { kind, pattern } of KINDS) {
        if (picked.length >= max) break
        const hit = candidates.find((c) => !picked.some((p) => p.url === c.url) && (pattern.test(new URL(c.url).pathname) || pattern.test(c.text)))
        if (hit) picked.push({ url: hit.url, kind })
    }
    return picked
}
