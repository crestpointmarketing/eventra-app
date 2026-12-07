import { z } from 'zod'

/**
 * What the model may propose from an organizer document. Every value carries the exact words
 * it came from; verifyExtraction drops anything whose quote is not in the document text.
 */
const quote = z.string().trim().min(3).max(600)
const text = (max = 500) => z.string().trim().min(1).max(max)
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const money = z.number().nonnegative().max(1e10)
const currency = z.string().regex(/^[A-Z]{3}$/)
const count = z.number().int().nonnegative().max(10_000_000)
const share = z.record(z.string().max(80), z.union([z.number(), z.string().max(80)]))

export const DEADLINE_TYPES = ['booth_application', 'sponsorship', 'cfp', 'early_bird', 'hotel_block', 'exhibitor_listing', 'utilities_order', 'warehouse_receiving', 'venue_shipping', 'move_in', 'move_out', 'other'] as const
export const PACKAGE_TYPES = ['booth', 'sponsorship', 'speaking', 'naming', 'other'] as const
export const CONTACT_ROLES = ['sales', 'sponsorship', 'exhibits', 'finance', 'media', 'other'] as const

const FACT_VALUES = {
    edition: { start_date: isoDate, end_date: isoDate, city: text(120), country: text(120), venue: text(300), venue_address: text(500), expo_hours: text(500) },
    audience: { expected_attendees: count, exhibitor_count: count, speaker_count: count, track_count: count, job_levels: share, industries: share, company_sizes: share, regions: share },
    logistics: {
        service_contractors: z.array(text(200)).min(1).max(20), shipping_notes: text(2000), warehouse_address: text(500), venue_shipping_address: text(500),
        booth_inclusions: text(2000), lead_capture_method: text(500), hotel_notes: text(2000), venue_rules: text(2000),
    },
} as const
const SHARE_FIELDS = ['job_levels', 'industries', 'company_sizes', 'regions']
const nullish = <T extends z.ZodTypeAny>(t: T) => t.nullable().optional()
const ITEMS = {
    packages: z.object({
        name: text(200), package_type: z.enum(PACKAGE_TYPES), price: nullish(money), currency: nullish(currency), booth_size: nullish(text(100)),
        benefits: z.array(text(300)).max(40).default([]), quantity: nullish(count), sold_out: nullish(z.boolean()),
        early_price: nullish(money), early_deadline: nullish(isoDate), quote,
    }),
    deadlines: z.object({ deadline_type: z.enum(DEADLINE_TYPES), label: nullish(text(200)), due_date: isoDate, quote }),
    tickets: z.object({ name: text(200), price: nullish(money), currency: nullish(currency), includes: nullish(text(500)), quote }),
    contacts: z.object({ name: text(200), role: z.enum(CONTACT_ROLES), title: nullish(text(200)), email: nullish(z.string().email().max(200)), phone: nullish(text(60)), quote }),
}

type FactGroup = Record<string, { value: unknown; quote: string }>
export interface RawExtraction {
    summary: string | null
    edition: FactGroup
    audience: FactGroup
    logistics: FactGroup
    packages: z.infer<typeof ITEMS.packages>[]
    deadlines: z.infer<typeof ITEMS.deadlines>[]
    tickets: z.infer<typeof ITEMS.tickets>[]
    contacts: z.infer<typeof ITEMS.contacts>[]
}

/** Light clean-up before validation: blanks become null, "usd" becomes "USD". */
function tidy(value: unknown): unknown {
    if (typeof value === 'string') return value.trim() === '' ? null : value
    if (Array.isArray(value)) return value.map(tidy)
    if (value && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, k === 'currency' && typeof v === 'string' ? v.trim().toUpperCase() : tidy(v)]))
    }
    return value
}
/** The model returns shares as [{label, percent}] (strict schemas cannot have free keys); store them as a map. */
function sharesToMap(value: unknown) {
    if (!Array.isArray(value)) return value
    const pairs = value.filter((x): x is { label: string; percent: number } => !!x && typeof x === 'object' && typeof (x as { label?: unknown }).label === 'string')
    return pairs.length ? Object.fromEntries(pairs.map((x) => [x.label, x.percent])) : null
}

/**
 * Validates each proposed value on its own: one malformed price or email drops that item only,
 * never the whole document. `invalid` counts what was dropped here.
 */
export function parseRawExtraction(input: unknown): { raw: RawExtraction; invalid: number } {
    const data = (tidy(input) ?? {}) as Record<string, unknown>
    let invalid = 0
    const facts = (group: keyof typeof FACT_VALUES) => {
        const out: FactGroup = {}
        const source = (data[group] && typeof data[group] === 'object' ? data[group] : {}) as Record<string, { value?: unknown; quote?: unknown } | null>
        for (const [key, schema] of Object.entries(FACT_VALUES[group]) as [string, z.ZodTypeAny][]) {
            const item = source[key]
            // Strict output fills unstated fields with an empty quote; that means "not stated", not an error.
            if (item === null || item === undefined || item.quote === null || item.quote === undefined) continue
            const raw = SHARE_FIELDS.includes(key) ? sharesToMap(item.value) : item.value
            if (raw === null || raw === undefined) continue
            const value = schema.safeParse(raw)
            const words = quote.safeParse(item.quote)
            if (value.success && words.success) out[key] = { value: value.data, quote: words.data }
            else invalid++
        }
        return out
    }
    const list = <K extends keyof typeof ITEMS>(key: K, max: number): z.infer<(typeof ITEMS)[K]>[] => {
        const items = Array.isArray(data[key]) ? (data[key] as unknown[]).slice(0, max) : []
        const kept: z.infer<(typeof ITEMS)[K]>[] = []
        for (const item of items) {
            const ok = ITEMS[key].safeParse(item)
            if (ok.success) kept.push(ok.data as z.infer<(typeof ITEMS)[K]>)
            else invalid++
        }
        return kept
    }
    return {
        raw: {
            summary: typeof data.summary === 'string' ? data.summary.slice(0, 1000) : null,
            edition: facts('edition'), audience: facts('audience'), logistics: facts('logistics'),
            packages: list('packages', 60), deadlines: list('deadlines', 60), tickets: list('tickets', 40), contacts: list('contacts', 40),
        },
        invalid,
    }
}

// JSON Schema for OpenAI structured outputs (strict mode): every key present, unknown values null.
const nul = (type: string) => ({ type: [type, 'null'] })
const strictObject = (properties: Record<string, unknown>, nullable = false) => ({
    type: nullable ? ['object', 'null'] : 'object', properties, required: Object.keys(properties), additionalProperties: false,
})
const factSchema = (value: unknown) => strictObject({ value, quote: { type: 'string' } }, true)
const shares = factSchema({ type: 'array', items: strictObject({ label: { type: 'string' }, percent: { type: 'number' } }) })
export const EXTRACTION_JSON_SCHEMA = strictObject({
    summary: nul('string'),
    edition: strictObject(Object.fromEntries(Object.keys(FACT_VALUES.edition).map((k) => [k, factSchema({ type: 'string' })]))),
    audience: strictObject({
        expected_attendees: factSchema({ type: 'integer' }), exhibitor_count: factSchema({ type: 'integer' }),
        speaker_count: factSchema({ type: 'integer' }), track_count: factSchema({ type: 'integer' }),
        job_levels: shares, industries: shares, company_sizes: shares, regions: shares,
    }),
    logistics: strictObject(Object.fromEntries(Object.keys(FACT_VALUES.logistics).map((k) => [k, factSchema(k === 'service_contractors' ? { type: 'array', items: { type: 'string' } } : { type: 'string' })]))),
    packages: {
        type: 'array', items: strictObject({
            name: { type: 'string' }, package_type: { type: 'string', enum: [...PACKAGE_TYPES] }, price: nul('number'), currency: nul('string'),
            booth_size: nul('string'), benefits: { type: 'array', items: { type: 'string' } }, quantity: nul('integer'), sold_out: nul('boolean'),
            early_price: nul('number'), early_deadline: nul('string'), quote: { type: 'string' },
        }),
    },
    deadlines: { type: 'array', items: strictObject({ deadline_type: { type: 'string', enum: [...DEADLINE_TYPES] }, label: nul('string'), due_date: { type: 'string' }, quote: { type: 'string' } }) },
    tickets: { type: 'array', items: strictObject({ name: { type: 'string' }, price: nul('number'), currency: nul('string'), includes: nul('string'), quote: { type: 'string' } }) },
    contacts: { type: 'array', items: strictObject({ name: { type: 'string' }, role: { type: 'string', enum: [...CONTACT_ROLES] }, title: nul('string'), email: nul('string'), phone: nul('string'), quote: { type: 'string' } }) },
})

export interface Located { quote: string; page: number | null }
export type ProposedFact<T> = { value: T } & Located
export interface Extraction {
    summary: string | null
    edition: Record<string, ProposedFact<unknown>>
    audience: Record<string, ProposedFact<unknown>>
    logistics: Record<string, ProposedFact<unknown>>
    packages: (Omit<RawExtraction['packages'][number], 'quote'> & Located)[]
    deadlines: (Omit<RawExtraction['deadlines'][number], 'quote'> & Located)[]
    tickets: (Omit<RawExtraction['tickets'][number], 'quote'> & Located)[]
    contacts: (Omit<RawExtraction['contacts'][number], 'quote'> & Located)[]
    /** Proposals removed because their quote or number was not found in the document. */
    dropped: number
    truncated: boolean
}

/** Lower-case, unify quotes/dashes, collapse whitespace: tolerant of PDF line breaks, nothing else. */
export function normalizeForMatch(value: string) {
    return value
        .normalize('NFKC')
        .replace(/[‘’‛′]/g, "'")
        .replace(/[“”‟″]/g, '"')
        .replace(/[‐-―−]/g, '-')
        .replace(/­/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase()
}

/** Page markers are written by the text extractor as "[[page N]]". */
export const PAGE_MARKER = /\[\[page (\d+)\]\]/g

export function locateQuote(quoteText: string, documentText: string): Located | null {
    const needle = normalizeForMatch(quoteText.replace(/^["'“”]+|["'“”]+$/g, ''))
    if (needle.length < 3) return null
    const pages: { page: number | null; text: string }[] = []
    const markers = [...documentText.matchAll(PAGE_MARKER)]
    if (!markers.length) pages.push({ page: null, text: documentText })
    else markers.forEach((m, i) => pages.push({ page: Number(m[1]), text: documentText.slice(m.index! + m[0].length, markers[i + 1]?.index ?? documentText.length) }))
    for (const p of pages) if (normalizeForMatch(p.text).includes(needle)) return { quote: quoteText.trim(), page: p.page }
    // A quote may straddle a page break.
    if (normalizeForMatch(documentText.replace(PAGE_MARKER, ' ')).includes(needle)) return { quote: quoteText.trim(), page: null }
    return null
}

/** The digits of a number must appear in its quote ("$14,000" for 14000), so a price cannot be invented. */
export function numberInQuote(value: number, quoteText: string) {
    // Drop thousands separators ("14,000", "14 000") but keep separate numbers apart.
    const plain = quoteText.replace(/(\d)[,  ](?=\d{3}(?!\d))/g, '$1')
    const numbers = (plain.match(/\d+(?:\.\d+)?/g) ?? []).map(Number)
    if (numbers.some((n) => Math.abs(n - value) < 0.005)) return true
    // "$1.2M" or "14k" style
    for (const m of plain.toLowerCase().matchAll(/(\d+(?:\.\d+)?)\s*(k|m|million|thousand)\b/g)) {
        const factor = /^(m|million)$/.test(m[2]) ? 1e6 : 1e3
        if (Math.abs(Number(m[1]) * factor - value) < 1) return true
    }
    return false
}

/** Names and places must be written in their quote, so "USA" cannot be inferred from "Austin, Texas". */
const WORDS_IN_QUOTE = new Set(['city', 'country', 'venue', 'venue_address', 'warehouse_address', 'venue_shipping_address', 'lead_capture_method'])

export function verifyExtraction(raw: RawExtraction, documentText: string, truncated = false, invalid = 0): Extraction {
    let dropped = invalid
    const keepFacts = (group: Record<string, { value: unknown; quote: string } | undefined>) => {
        const out: Record<string, ProposedFact<unknown>> = {}
        for (const [key, item] of Object.entries(group ?? {})) {
            if (!item) continue
            const located = locateQuote(item.quote, documentText)
            const wordsMissing = typeof item.value === 'string' && WORDS_IN_QUOTE.has(key) && !normalizeForMatch(item.quote).includes(normalizeForMatch(item.value))
            if (!located || wordsMissing || (typeof item.value === 'number' && !numberInQuote(item.value, item.quote))) { dropped++; continue }
            out[key] = { value: item.value, ...located }
        }
        return out
    }
    const keepList = <T extends { quote: string }>(items: T[], check: (item: T) => boolean = () => true) => items.flatMap((item) => {
        const located = locateQuote(item.quote, documentText)
        if (!located || !check(item)) { dropped++; return [] }
        const { quote: _quote, ...rest } = item
        return [{ ...rest, ...located }]
    })
    const edition = keepFacts(raw.edition as Record<string, { value: unknown; quote: string }>)
    if (edition.start_date && edition.end_date && String(edition.end_date.value) < String(edition.start_date.value)) { delete edition.end_date; dropped++ }
    return {
        summary: raw.summary?.trim() || null,
        edition,
        audience: keepFacts(raw.audience as Record<string, { value: unknown; quote: string }>),
        logistics: keepFacts(raw.logistics as Record<string, { value: unknown; quote: string }>),
        packages: keepList(raw.packages, (p) => (p.price == null || numberInQuote(p.price, p.quote)) && (p.price == null || !!p.currency)),
        deadlines: keepList(raw.deadlines),
        tickets: keepList(raw.tickets, (t) => (t.price == null || numberInQuote(t.price, t.quote)) && (t.price == null || !!t.currency)),
        contacts: keepList(raw.contacts, (c) => !c.email || normalizeForMatch(documentText).includes(c.email.toLowerCase())),
        dropped,
        truncated,
    }
}

export function extractionIsEmpty(e: Extraction) {
    return !Object.keys(e.edition).length && !Object.keys(e.audience).length && !Object.keys(e.logistics).length
        && !e.packages.length && !e.deadlines.length && !e.tickets.length && !e.contacts.length
}

export function buildExtractionPrompt(input: { editionName: string; year: number; startDate: string | null; docType: string; text: string }) {
    return [
        {
            role: 'system' as const,
            content: [
                'You extract facts about a trade show or conference from a document the organizer sent to exhibitors or sponsors.',
                'Return JSON only. Copy each "quote" verbatim from the document: the exact words that state the value, 3 to 300 characters.',
                'Only include a value that the document states explicitly. Never guess, convert, or fill in from general knowledge. Omit anything not stated.',
                `Dates must be YYYY-MM-DD. When the document gives a day and month without a year, use the edition year (${input.year}) unless the document says otherwise.`,
                'Prices are plain numbers in the stated currency (ISO code such as USD, EUR, GBP). Omit price if it is "on request" or not given.',
                'Use null for any value the document does not state, and an empty list when it lists nothing of that kind.',
                'job_levels, industries, company_sizes and regions are lists of {label, percent} using only the percentages the document states.',
                'packages: one entry per sponsorship tier, booth option or add-on that has its own name.',
                'deadlines: every dated cut-off or step, including move-in and move-out (set-up and breakdown).',
                "contacts: organizer staff only, not the reader's own company.",
                'summary: one or two plain sentences on what the document is and what it covers.',
            ].join('\n'),
        },
        {
            role: 'user' as const,
            content: `Event: ${input.editionName}${input.startDate ? ` (starts ${input.startDate})` : ''}\nDocument type (as labelled by the uploader): ${input.docType}\n\nDocument text:\n${input.text}`,
        },
    ]
}
