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
/** Event sites animate counters from 0; a stated audience figure is never zero. */
const positive = z.number().int().min(1).max(10_000_000)
const share = z.record(z.string().max(80), z.union([z.number(), z.string().max(80)]))

export const DEADLINE_TYPES = ['booth_application', 'sponsorship', 'cfp', 'early_bird', 'hotel_block', 'exhibitor_listing', 'utilities_order', 'warehouse_receiving', 'venue_shipping', 'move_in', 'move_out', 'other'] as const
export const PACKAGE_TYPES = ['booth', 'sponsorship', 'speaking', 'naming', 'other'] as const
export const CONTACT_ROLES = ['sales', 'sponsorship', 'exhibits', 'finance', 'media', 'other'] as const

const FACT_VALUES = {
    edition: { start_date: isoDate, end_date: isoDate, city: text(120), country: text(120), venue: text(300), venue_address: text(500), expo_hours: text(500) },
    audience: { expected_attendees: positive, exhibitor_count: positive, speaker_count: positive, track_count: positive, job_levels: share, industries: share, company_sizes: share, regions: share },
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
    hotels: z.object({
        name: text(200), address: nullish(text(300)), nightly_rate: nullish(money), currency: nullish(currency),
        booking_url: nullish(z.string().url().max(500)), booking_deadline: nullish(isoDate), distance_note: nullish(text(200)), quote,
    }),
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
    hotels: z.infer<typeof ITEMS.hotels>[]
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
    // A listed audience group without a stated share comes back as 0%: that is no figure at all.
    const pairs = value.filter((x): x is { label: string; percent: number } => !!x && typeof x === 'object' && typeof (x as { label?: unknown }).label === 'string' && typeof (x as { percent?: unknown }).percent === 'number' && (x as { percent: number }).percent > 0)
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
            packages: list('packages', 60), deadlines: list('deadlines', 60), tickets: list('tickets', 40), contacts: list('contacts', 40), hotels: list('hotels', 20),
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
    hotels: {
        type: 'array', items: strictObject({
            name: { type: 'string' }, address: nul('string'), nightly_rate: nul('number'), currency: nul('string'),
            booking_url: nul('string'), booking_deadline: nul('string'), distance_note: nul('string'), quote: { type: 'string' },
        }),
    },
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
    /** Official hotels. Absent on extractions stored before hotels were read. */
    hotels: (Omit<RawExtraction['hotels'][number], 'quote'> & Located)[]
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

const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']

/**
 * A date must be written in its quote: the day number and the month, by name ("Aug 2–5",
 * "1st August") or in numeric form ("8/2", "2027-08-02"). "[INSERT DATE]" supports nothing.
 */
export function dateInQuote(date: string, quoteText: string) {
    const [y, m, d] = date.split('-').map(Number)
    const q = normalizeForMatch(quoteText)
    if (q.includes(date)) return true
    const name = MONTH_NAMES[m - 1]
    const hasMonth = new RegExp(`\\b${name.slice(0, 3)}(${name.slice(3)}|\\.)?(?![a-z])`).test(q)
    const numbers = (q.match(/\d+/g) ?? []).map(Number)
    if (hasMonth && numbers.includes(d)) return true
    // Numeric dates: 8/2, 08/02/2027, 2.8.2027 (either order), with this year or none.
    for (const match of q.matchAll(/(\d{1,4})[./-](\d{1,2})(?:[./-](\d{2,4}))?/g)) {
        const [a, b, c] = [Number(match[1]), Number(match[2]), match[3] ? Number(match[3]) : null]
        const yearOk = c === null || c === y || c === y % 100 || a === y
        if (yearOk && ((a === m && b === d) || (a === d && b === m) || (a === y && b === m && c === d))) return true
    }
    return false
}

/** Attendee passes sometimes arrive labelled as packages; they belong with tickets. */
export function isAttendeePass(name: string) {
    return /\b(pass(es)?|ticket|admission|delegate|registration|early[- ]?bird|regular (price|rate)|standard (price|rate)|full (price|rate)|on-?site (price|rate)|student)\b/i.test(name)
        && !/\b(sponsor\w*|exhibit\w*|booth|stand|table ?top|partner\w*)\b/i.test(name)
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
const WORDS_IN_QUOTE = new Set(['city', 'country', 'venue', 'venue_address', 'warehouse_address', 'venue_shipping_address', 'lead_capture_method', 'expo_hours', 'shipping_notes', 'booth_inclusions', 'hotel_notes', 'venue_rules'])

/** A count must sit next to words naming what it counts: "50+ leading experts" is not 50 exhibitors. */
const COUNT_CONTEXT: Record<string, RegExp> = {
    expected_attendees: /attend|delegate|participant|visitor|people|professional|leader|executive|pioneer|engineer|guest|registrant|decision|innovator|member|audience/i,
    exhibitor_count: /exhibit|sponsor|vendor|booth|stand|compan|brand|partner|solution provider/i,
    speaker_count: /speaker|presenter|panelist|keynote/i,
    track_count: /track|stage|stream|theatre|theater/i,
}

/** Opening hours must state a time of day. */
const HAS_TIME = /\d{1,2}(:\d{2})?\s*(a\.?m\.?|p\.?m\.?)|\b\d{1,2}:\d{2}\b|\b\d{1,2}h\d{0,2}\b/i

const US_STATES = new Set(['alabama', 'alaska', 'arizona', 'arkansas', 'california', 'colorado', 'connecticut', 'delaware', 'florida', 'georgia', 'hawaii', 'idaho', 'illinois', 'indiana', 'iowa', 'kansas', 'kentucky', 'louisiana', 'maine', 'maryland', 'massachusetts', 'michigan', 'minnesota', 'mississippi', 'missouri', 'montana', 'nebraska', 'nevada', 'new hampshire', 'new jersey', 'new mexico', 'north carolina', 'north dakota', 'ohio', 'oklahoma', 'oregon', 'pennsylvania', 'rhode island', 'south carolina', 'south dakota', 'tennessee', 'texas', 'utah', 'vermont', 'virginia', 'west virginia', 'wisconsin', 'wyoming', 'usa', 'united states'])

function factSupported(key: string, value: unknown, quoteText: string) {
    if (typeof value === 'number') return numberInQuote(value, quoteText) && (!COUNT_CONTEXT[key] || COUNT_CONTEXT[key].test(quoteText))
    // Every audience share must be a percentage written in the quote; a list of groups is not a split.
    if (SHARE_FIELDS.includes(key)) {
        const shares = Object.values((value ?? {}) as Record<string, unknown>)
        return shares.length > 0 && /%|percent/i.test(quoteText) && shares.every((v) => typeof v === 'number' && numberInQuote(v, quoteText))
    }
    if (typeof value === 'string') {
        if (key === 'city' && US_STATES.has(normalizeForMatch(value))) return false
        if (key === 'expo_hours' && !HAS_TIME.test(value)) return false
        if (WORDS_IN_QUOTE.has(key)) return normalizeForMatch(quoteText).includes(normalizeForMatch(value))
    }
    return true
}

/** Dates for an edition must fall near its year; anything else describes another edition. */
export function dateFitsEdition(date: string, year: number | undefined) {
    if (!year) return true
    const y = Number(date.slice(0, 4))
    return y >= year - 1 && y <= year + 1
}

/**
 * A deadline must belong to this edition: within 400 days before its start (and no later than a
 * month after it ends) when the dates are known, otherwise in the edition's own year; and its
 * quote must not name another year's edition ("Sponsor applications for NeurIPS 2026 close").
 */
export function deadlineFitsEdition(due: string, quoteText: string, edition: { year?: number; start?: string | null; end?: string | null; name?: string }) {
    if (edition.start) {
        const day = 86_400_000
        const start = Date.parse(edition.start), end = Date.parse(edition.end ?? edition.start), at = Date.parse(due)
        if (at < start - 400 * day || at > end + 31 * day) return false
    } else if (edition.year && Number(due.slice(0, 4)) !== edition.year) {
        return false
    }
    return !mentionsOtherEdition(quoteText, edition)
}

/** True when the quote names the same event with a different year ("NeurIPS 2026", "NeurIPS '26"). */
export function mentionsOtherEdition(quoteText: string, edition: { year?: number; name?: string }) {
    const series = edition.name?.replace(/\(.*?\)/g, '').replace(/\b20\d{2}\b/g, '').trim()
    if (!series || !edition.year || series.length < 3) return false
    const escaped = series.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    for (const m of quoteText.matchAll(new RegExp(`${escaped}\\s*'?((?:20)?\\d{2})\\b`, 'gi'))) {
        const y = Number(m[1].length === 2 ? `20${m[1]}` : m[1])
        if (y !== edition.year) return true
    }
    return false
}

export function verifyExtraction(raw: RawExtraction, documentText: string, truncated = false, invalid = 0, editionYear?: number, target: { start?: string | null; end?: string | null; name?: string } = {}): Extraction {
    let dropped = invalid
    const keepFacts = (group: Record<string, { value: unknown; quote: string } | undefined>) => {
        const out: Record<string, ProposedFact<unknown>> = {}
        for (const [key, item] of Object.entries(group ?? {})) {
            if (!item) continue
            const located = locateQuote(item.quote, documentText)
            if (!located || !factSupported(key, item.value, item.quote) || mentionsOtherEdition(item.quote, { ...target, year: editionYear })) { dropped++; continue }
            out[key] = { value: item.value, ...located }
        }
        return out
    }
    const keepList = <T extends { quote: string }>(items: T[], check: (item: T) => boolean = () => true) => items.flatMap((item) => {
        const located = locateQuote(item.quote, documentText)
        if (!located || !check(item) || mentionsOtherEdition(item.quote, { ...target, year: editionYear })) { dropped++; return [] }
        const { quote: _quote, ...rest } = item
        return [{ ...rest, ...located }]
    })
    const edition = keepFacts(raw.edition as Record<string, { value: unknown; quote: string }>)
    // The edition itself must happen in its own year (a "NeurIPS 2027" page often still shows the
    // December 2026 meeting); only the end may spill into January. Deadlines may be a year earlier.
    for (const key of ['start_date', 'end_date']) {
        const value = edition[key] && String(edition[key].value)
        const year = value ? Number(value.slice(0, 4)) : 0
        const inYear = !editionYear || year === editionYear || (key === 'end_date' && year === editionYear + 1 && value!.slice(5, 7) === '01')
        if (edition[key] && (!inYear || !dateInQuote(value!, edition[key].quote))) { delete edition[key]; dropped++ }
    }
    if (edition.start_date && edition.end_date && String(edition.end_date.value) < String(edition.start_date.value)) { delete edition.end_date; dropped++ }
    const passes = raw.packages.filter((p) => isAttendeePass(p.name))
    const packages = raw.packages.filter((p) => !isAttendeePass(p.name))
    const tickets = [...raw.tickets, ...passes.filter((p) => !raw.tickets.some((t) => t.name.toLowerCase() === p.name.toLowerCase())).map((p) => ({ name: p.name, price: p.price, currency: p.currency, includes: p.benefits?.length ? p.benefits.join('; ') : null, quote: p.quote }))]
    return {
        summary: raw.summary?.trim() || null,
        edition,
        audience: keepFacts(raw.audience as Record<string, { value: unknown; quote: string }>),
        logistics: keepFacts(raw.logistics as Record<string, { value: unknown; quote: string }>),
        packages: keepList(packages, (p) => (p.price == null || numberInQuote(p.price, p.quote)) && (p.price == null || !!p.currency) && (!p.early_deadline || dateInQuote(p.early_deadline, p.quote))),
        deadlines: keepList(raw.deadlines, (d) => dateFitsEdition(d.due_date, editionYear) && dateInQuote(d.due_date, d.quote) && deadlineFitsEdition(d.due_date, d.quote, { ...target, year: editionYear })),
        tickets: keepList(tickets, (t) => (t.price == null || numberInQuote(t.price, t.quote)) && (t.price == null || !!t.currency)),
        contacts: keepList(raw.contacts, (c) => !c.email || normalizeForMatch(documentText).includes(c.email.toLowerCase())),
        hotels: keepList(raw.hotels ?? [], (h) => hotelSupported(h, documentText, editionYear)).map((h) => ({
            ...h,
            // A booking link is kept only when the page or document actually contains it.
            booking_url: h.booking_url && documentText.includes(h.booking_url) ? h.booking_url : null,
        })),
        dropped,
        truncated,
    }
}

/**
 * An official hotel must be named in its quote or, word for word, in the text; any rate or
 * book-by date must be stated in the quote (a rate without a currency is not a rate).
 */
export function hotelSupported(h: { name: string; nightly_rate?: number | null; currency?: string | null; booking_deadline?: string | null; quote: string }, documentText: string, editionYear?: number) {
    const quote = normalizeForMatch(h.quote)
    // Named in its quote, or (the quote often says "the room block is full") named word for word in the text.
    const word = normalizeForMatch(h.name).split(' ').find((w) => w.length >= 4 && !['hotel', 'resort', 'suites', 'the'].includes(w))
    if (word && !quote.includes(word) && !normalizeForMatch(documentText).includes(normalizeForMatch(h.name))) return false
    if (h.nightly_rate != null && (!h.currency || !numberInQuote(h.nightly_rate, h.quote))) return false
    if (h.booking_deadline && (!dateInQuote(h.booking_deadline, h.quote) || !dateFitsEdition(h.booking_deadline, editionYear))) return false
    return documentText.length > 0
}

// ------------------------------------------------- which event a file is about --

/** Words that name a kind of event rather than a particular one. */
const GENERIC_NAMES = new Set(['ai', 'summit', 'conference', 'expo', 'the ai summit', 'ai summit', 'ai conference', 'world', 'forum', 'symposium', 'annual meeting'])

/**
 * The ways a document is likely to name an event: its full name without the year, an
 * acronym in brackets ("Digital Infrastructure World (DIW)") and a leading brand token
 * ("HIMSS ...", "Ai4"). Bracketed words that are not acronyms, such as a city, are skipped.
 */
export function eventNameVariants(name: string, aliases: string[] = []): string[] {
    const out = new Set<string>()
    const add = (s: string) => {
        const n = normalizeForMatch(s).replace(/^the /, '')
        if (n.length >= 3 && !GENERIC_NAMES.has(n)) out.add(n)
    }
    const acronym = (s: string) => !/\s/.test(s) && (/[A-Z].*[A-Z]/.test(s) || (/\d/.test(s) && /[A-Za-z]/.test(s)))
    for (const raw of [name, ...aliases]) {
        const base = raw.replace(/\b(19|20)\d{2}\b/g, ' ').replace(/\s+/g, ' ').trim()
        add(base.replace(/\s*\([^)]*\)/g, ' '))
        for (const m of base.matchAll(/\(([^)]+)\)/g)) if (acronym(m[1].trim())) add(m[1].trim())
        const first = base.replace(/^the\s+/i, '').split(/\s+/)[0] ?? ''
        if (acronym(first)) add(first)
    }
    return [...out]
}

function countMentions(normalizedText: string, variants: string[]) {
    let n = 0
    for (const v of variants) {
        const escaped = v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        n += normalizedText.match(new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, 'g'))?.length ?? 0
    }
    return n
}

export interface EventCheck { mentioned: boolean; looks_like: string | null }

/**
 * Whether a document names the event it was uploaded to. When it does not, the event it
 * names most often (at least twice) is suggested, so a file uploaded to the wrong page is
 * caught before its values are added there.
 */
export function checkDocumentEvent(
    documentText: string,
    target: { names: string[]; aliases?: string[] },
    others: { name: string; aliases?: string[] }[],
): EventCheck {
    const text = normalizeForMatch(documentText.replace(PAGE_MARKER, ' '))
    const own = new Set(target.names.flatMap((n) => eventNameVariants(n, target.aliases)))
    if (countMentions(text, [...own]) > 0) return { mentioned: true, looks_like: null }
    let best: { name: string; count: number } | null = null
    for (const o of others) {
        const variants = eventNameVariants(o.name, o.aliases).filter((v) => !own.has(v))
        const count = countMentions(text, variants)
        if (count >= 2 && (!best || count > best.count)) best = { name: o.name, count }
    }
    return { mentioned: false, looks_like: best?.name ?? null }
}

export function extractionIsEmpty(e: Extraction) {
    return !Object.keys(e.edition).length && !Object.keys(e.audience).length && !Object.keys(e.logistics).length
        && !e.packages.length && !e.deadlines.length && !e.tickets.length && !e.contacts.length && !(e.hotels ?? []).length
}

export function buildExtractionPrompt(input: { editionName: string; year: number; startDate: string | null; docType: string; text: string; source?: 'document' | 'website' }) {
    const website = input.source === 'website'
    return [
        {
            role: 'system' as const,
            content: [
                website
                    ? 'You extract facts about one edition of a trade show or conference from pages of its official website. Each page starts with a [[page N]] marker.'
                    : 'You extract facts about a trade show or conference from a document the organizer sent to exhibitors or sponsors.',
                `Only extract facts about the ${input.editionName} edition (${input.year}). Event sites and documents often mention an earlier or later year: ignore anything about another edition.`,
                'Return JSON only. Copy each "quote" verbatim from the document: the exact words that state the value, 3 to 300 characters.',
                'Only include a value that the document states explicitly. Never guess, convert, or fill in from general knowledge. Omit anything not stated.',
                `Dates must be YYYY-MM-DD. When the document gives a day and month without a year, use the edition year (${input.year}) unless the document says otherwise.`,
                'Prices are plain numbers in the stated currency (ISO code such as USD, EUR, GBP). Omit price if it is "on request" or not given.',
                'Use null for any value the document does not state, and an empty list when it lists nothing of that kind.',
                'job_levels, industries, company_sizes and regions are lists of {label, percent} using only the percentages the document states.',
                'packages: only what exhibitors or sponsors buy (sponsorship tiers, booths, sponsor add-ons), one entry per named option. Attendee passes and conference tickets go in tickets, never in packages.',
                'Ignore counters that show 0 or a placeholder; they are animations, not facts.',
                'deadlines: every dated cut-off or step for exhibitors, sponsors or speakers. move_in and move_out are only exhibitor set-up and breakdown, never attendee arrival or departure advice. Leave out any deadline whose date is not written.',
                "contacts: organizer staff only, not the reader's own company.",
                'hotels: hotels the organizer names for this event (official, partner or room-block hotels), with the event rate per night and the book-by date only when stated. Not hotels merely described as nearby attractions. The quote is the sentence that names the hotel (and states its rate, if any).',
                'summary: one or two plain sentences on what the document is and what it covers.',
            ].join('\n'),
        },
        {
            role: 'user' as const,
            content: `Event: ${input.editionName}${input.startDate ? ` (starts ${input.startDate})` : ''}\n${website ? 'Source: official website' : `Document type (as labelled by the uploader): ${input.docType}`}\n\n${website ? 'Pages' : 'Document text'}:\n${input.text}`,
        },
    ]
}
