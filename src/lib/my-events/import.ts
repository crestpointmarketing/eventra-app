import { TOOK_PART, type ParticipationType } from '@/lib/atlas/types'
import { eventNameVariants, normalizeForMatch } from '@/lib/atlas/extraction'
import type { GoAgain, HistoryParticipation } from '@/lib/my-events/history'

// Importing a company's event history from a tracker spreadsheet.
//
// The file is read as a grid of cells. Each column is given a meaning (by the
// AI or by its header, and always correctable by the person importing), and
// every value written afterwards is the content of a cell: nothing is inferred
// from general knowledge. An empty or unreadable cell stays unknown, never 0.

export type Cell = string | number | null
export interface RawSheet { name: string; rows: Cell[][] }

export const FIELDS = {
    ignore: 'Not imported',
    event_name: 'Event name',
    year: 'Year',
    start_date: 'Start date',
    end_date: 'End date',
    city: 'City',
    country: 'Country',
    participation_type: 'How we took part',
    owner: 'Owner',
    attendees: 'People who went',
    package_name: 'Package',
    booth_number: 'Booth number',
    cost: 'Cost (this column is one cost item)',
    cost_item: 'Cost item name',
    cost_amount: 'Cost amount',
    vendor: 'Vendor',
    currency: 'Currency',
    hotel_name: 'Hotel',
    check_in: 'Check-in',
    check_out: 'Check-out',
    lodging_total: 'Lodging total',
    leads: 'Leads captured',
    meetings: 'Meetings held',
    pipeline: 'Pipeline value',
    rating: 'Rating (1–5)',
    go_again: 'Go again?',
    went_well: 'What went well',
    to_improve: 'What to improve',
    notes: 'Notes / summary',
} as const
export type FieldKey = keyof typeof FIELDS
export const FIELD_KEYS = Object.keys(FIELDS) as FieldKey[]
/** Column index → meaning. Columns left out are not imported. */
export type ColumnMap = Record<number, FieldKey>

const text = (cell: Cell | undefined) => (cell === null || cell === undefined ? '' : String(cell).trim())

// ------------------------------------------------------------ the header --

/** The header is the first of the top rows with the most text cells. */
export function headerRowIndex(rows: Cell[][]) {
    let best = 0, bestCount = 0
    rows.slice(0, 15).forEach((row, i) => {
        const count = row.filter((c) => typeof c === 'string' && c.trim() && !/^\d/.test(c.trim())).length
        if (count > bestCount) { best = i; bestCount = count }
    })
    return best
}

export interface SheetShape { name: string; headerRow: number; headers: string[]; samples: string[][]; dataRows: number }

/** Headers and a few example values per column: what a person, or the AI, needs to say what a column holds. */
export function sheetShape(sheet: RawSheet, sampleRows = 5): SheetShape {
    const headerRow = headerRowIndex(sheet.rows)
    const header = sheet.rows[headerRow] ?? []
    const data = sheet.rows.slice(headerRow + 1).filter((row) => row.some((c) => text(c)))
    const width = Math.max(header.length, ...data.slice(0, 50).map((r) => r.length), 0)
    const headers = Array.from({ length: width }, (_, i) => text(header[i]))
    const samples = headers.map((_, col) => {
        const seen: string[] = []
        for (const row of data) {
            const value = text(row[col])
            if (value && !seen.includes(value)) seen.push(value.length > 60 ? `${value.slice(0, 60)}…` : value)
            if (seen.length >= sampleRows) break
        }
        return seen
    })
    return { name: sheet.name, headerRow, headers, samples, dataRows: data.length }
}

const HEADER_RULES: [RegExp, FieldKey][] = [
    [/^(event|show|conference|trade ?show|expo)( name| title)?$|event name|show name|conference name/, 'event_name'],
    [/^(year|yr|edition|fiscal year|fy)$/, 'year'],
    [/check[- ]?in|arrival/, 'check_in'],
    [/check[- ]?out|departure/, 'check_out'],
    [/^(start|start date|from|date|dates|event dates?|begins?)$|start date/, 'start_date'],
    [/^(end|end date|to|until|ends?)$|end date/, 'end_date'],
    [/^(city|location|town)$/, 'city'],
    [/^(country|nation)$/, 'country'],
    [/participation|engagement|involvement|^(type|role|status|presence|level)$|sponsor(ship)? level|attend(ing)? as/, 'participation_type'],
    [/^(owner|lead|event lead|event owner|responsible|poc|point of contact|manager)$/, 'owner'],
    [/attendee|who (went|attended|is going)|staff|people|team|travell?ers?|delegates?/, 'attendees'],
    [/package|tier/, 'package_name'],
    [/booth (number|no|#)|stand (number|no|#)|^booth$|^stand$/, 'booth_number'],
    [/^(cost |expense )?(item|description|category|line item|expense)$/, 'cost_item'],
    [/^(amount|cost|price|spend|expense amount|actual|actual cost)$/, 'cost_amount'],
    [/vendor|supplier|payee/, 'vendor'],
    [/^(currency|ccy|cur)$/, 'currency'],
    [/hotel name|^hotel$|^lodging$|accommodation$|where (we )?stayed/, 'hotel_name'],
    [/(hotel|lodging|accommodation|room) (cost|total|spend|fee|amount)/, 'lodging_total'],
    [/leads?( captured| collected| scanned| generated)?$|badge scans?/, 'leads'],
    [/meetings?( held| booked)?$/, 'meetings'],
    [/pipeline|opportunit(y|ies) value|revenue influenced/, 'pipeline'],
    [/^(rating|score|stars)$/, 'rating'],
    [/go again|return next|attend again|repeat|renew/, 'go_again'],
    [/went well|highlights?|wins?$/, 'went_well'],
    [/improve|lessons|next time|lowlights?/, 'to_improve'],
    [/notes?|comments?|summary|takeaways?|insights?|outcome|review/, 'notes'],
    [/cost|fee|spend|expense|price|total|\$|invoice|shipping|freight|travel|flight|airfare|registration|ticket|sponsorship|meals?|swag|print/, 'cost'],
]
const SINGLE: FieldKey[] = FIELD_KEYS.filter((k) => k !== 'cost' && k !== 'ignore')

/**
 * A first reading of the columns from their headers, checked against the example values.
 * Used when the AI is unavailable. A "Total" column is left out when the costs it adds up
 * are imported too, so nothing is counted twice.
 */
export function guessColumns(headers: string[], samples: string[][] = []): ColumnMap {
    const map: ColumnMap = {}
    const used = new Set<FieldKey>()
    const clean = (raw: string) => raw.toLowerCase().replace(/[_\n]+/g, ' ').replace(/\s+/g, ' ').replace(/[:*?]+$/, '').trim()
    headers.forEach((raw, i) => {
        const header = clean(raw)
        if (!header) return
        const values = samples[i] ?? []
        const allAmounts = values.length > 0 && values.every((v) => parseAmount(v) !== null)
        for (const [rule, found] of HEADER_RULES) {
            if (!rule.test(header)) continue
            let field = found
            // "Hotel" holding amounts is the hotel bill; "Attendees" holding numbers is a head-count, not names.
            if (field === 'hotel_name' && allAmounts) field = 'lodging_total'
            if (field === 'attendees' && allAmounts) return
            if (field !== 'cost' && used.has(field)) continue
            map[i] = field
            used.add(field)
            return
        }
    })
    const costs = Object.keys(map).map(Number).filter((i) => map[i] === 'cost')
    const totals = costs.filter((i) => /\btotal\b/.test(clean(headers[i])))
    if (costs.length > totals.length) for (const i of totals) delete map[i]
    return map
}

/** Keeps only meanings that exist, one column per meaning (several columns may each be a cost). */
export function cleanColumnMap(input: unknown, width: number): ColumnMap {
    const out: ColumnMap = {}
    const used = new Set<FieldKey>()
    if (!input || typeof input !== 'object') return out
    for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
        const col = Number(key)
        if (!Number.isInteger(col) || col < 0 || col >= width) continue
        if (typeof value !== 'string' || !(value in FIELDS) || value === 'ignore') continue
        const field = value as FieldKey
        if (SINGLE.includes(field) && used.has(field)) continue
        out[col] = field
        used.add(field)
    }
    return out
}

// --------------------------------------------------------- reading cells --

const BLANK = /^(-+|—|–|n\/?a|na|none|tbd|tbc|unknown|\?+|null)$/i

/**
 * An amount as written: "$1,200.50", "1200", "EUR 3 400". Blank, "TBD" and anything that is
 * not plainly a number give null. A currency is returned only when its ISO code is written;
 * a "$" or "€" sign alone never decides the currency.
 */
export function parseAmount(cell: Cell): { amount: number; currency: string | null } | null {
    if (cell === null || cell === undefined) return null
    if (typeof cell === 'number') return Number.isFinite(cell) && cell >= 0 ? { amount: Math.round(cell * 100) / 100, currency: null } : null
    const raw = cell.trim()
    if (!raw || BLANK.test(raw)) return null
    const code = raw.match(/\b([A-Z]{3})\b/)?.[1] ?? null
    let rest = raw.replace(/\b[A-Z]{3}\b/, '').replace(/[$€£¥]/g, '').replace(/\s/g, '')
    const scale = /k$/i.test(rest) ? 1000 : 1
    if (scale !== 1) rest = rest.slice(0, -1)
    if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(rest)) rest = rest.replace(/,/g, '')
    if (!/^\d+(\.\d+)?$/.test(rest)) return null
    return { amount: Math.round(Number(rest) * scale * 100) / 100, currency: code }
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const iso = (y: number, m: number, d: number) => {
    if (y < 1990 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31) return null
    const date = new Date(Date.UTC(y, m - 1, d))
    return date.getUTCMonth() === m - 1 ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null
}

/**
 * A calendar date, when the cell states one without doubt: an ISO date, a month by name
 * ("March 5, 2025", "5 Mar 2025", "Mar 5-7, 2025" gives the 5th), or day/month numbers that
 * can only be read one way. "3/4/2025" could be March or April, so it gives null.
 */
export function parseDate(cell: Cell): string | null {
    const raw = text(cell)
    if (!raw) return null
    let m = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
    if (m) return iso(Number(m[1]), Number(m[2]), Number(m[3]))
    const lower = raw.toLowerCase()
    const year = lower.match(/\b((?:19|20)\d{2})\b/)
    const month = MONTHS.findIndex((name) => new RegExp(`\\b${name}[a-z]*\\.?`).test(lower))
    if (month >= 0 && year) {
        const day = lower.replace(year[1], ' ').match(/\b(\d{1,2})(?:st|nd|rd|th)?\b/)
        return day ? iso(Number(year[1]), month + 1, Number(day[1])) : null
    }
    m = raw.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/)
    if (m) {
        const [a, b, y] = [Number(m[1]), Number(m[2]), Number(m[3])]
        if (a > 12 && b <= 12) return iso(y, b, a)
        if (b > 12 && a <= 12) return iso(y, a, b)
        if (a === b) return iso(y, a, b)
    }
    return null
}

export function parseYear(cell: Cell): number | null {
    if (typeof cell === 'number') return Number.isInteger(cell) && cell >= 1990 && cell <= 2200 ? cell : null
    const m = text(cell).match(/\b((?:19|20)\d{2})\b/)
    return m ? Number(m[1]) : null
}

const TYPE_RULES: [RegExp, ParticipationType][] = [
    [/declin|not (going|attending)|did ?n[o']?t (go|attend)|skip|pass(ed)?$|^no$/, 'declined'],
    [/withdr[ae]w|cancel|pulled out/, 'withdrawn'],
    [/not pursu/, 'not_pursued'],
    [/sponsor/, 'sponsor'],
    [/exhibit|booth|stand\b|table ?top/, 'exhibitor'],
    [/speak|present|panel|keynote/, 'speaker'],
    [/attend|walk|visit|delegate|participant/, 'attendee'],
    [/watch|follow|consider|evaluat|monitor|tbd|maybe|interested/, 'watching'],
]
/** How the company took part, when the cell says so in recognisable words. */
export function parseParticipation(cell: Cell): ParticipationType | null {
    const value = text(cell).toLowerCase()
    if (!value) return null
    for (const [rule, type] of TYPE_RULES) if (rule.test(value)) return type
    return null
}

/** Names from a cell: "Ana Li, Bo Chen; Cy Diaz". A bare head-count ("3") names nobody. */
export function splitPeople(cell: Cell): string[] {
    const out: string[] = []
    for (const part of text(cell).split(/[,;\n/&]|\band\b/i)) {
        const name = part.replace(/\(.*?\)/g, ' ').replace(/\s+/g, ' ').trim()
        if (!name || !/[\p{L}]/u.test(name) || BLANK.test(name) || name.length > 200) continue
        if (!out.some((n) => n.toLowerCase() === name.toLowerCase())) out.push(name)
    }
    return out
}

export function parseCount(cell: Cell): number | null {
    if (typeof cell === 'number') return Number.isInteger(cell) && cell >= 0 ? cell : null
    const raw = text(cell).replace(/,/g, '')
    return /^\d+$/.test(raw) ? Number(raw) : null
}

export function parseRating(cell: Cell): number | null {
    const m = text(cell).match(/^([1-5])(?:\.0)?(?:\s*(?:\/|out of)\s*5)?$/i)
    return m ? Number(m[1]) : null
}

export function parseGoAgain(cell: Cell): GoAgain | null {
    const value = text(cell).toLowerCase()
    if (/^(y|yes|definitely|go again|renew|return)\b/.test(value)) return 'yes'
    if (/^(n|no|never|do not|don'?t|skip)\b/.test(value)) return 'no'
    if (/^(maybe|tbd|unsure|possibly|undecided|depends)\b/.test(value)) return 'maybe'
    return null
}

// ------------------------------------------------------ rows into events --

/** Where a value was read. A spreadsheet gives sheet and row; a document gives `label`: the page and the words quoted. */
export interface Source { sheet: string; row: number; label?: string }
export interface ImportCost { item: string; amount: number; currency: string | null; vendor: string | null; source: Source }
export interface ImportStay { hotel_name: string; check_in: string | null; check_out: string | null; total: number | null; currency: string | null; source?: Source }
/** One value read from a document, with the words that state it. Shown to the person before anything is written. */
export interface Evidence { label: string; quote: string; page: number | null; /** Which document, when several were read together. */ file?: string }
export interface ImportReview {
    leads: number | null; meetings: number | null; pipeline: number | null; pipeline_currency: string | null
    rating: number | null; go_again: GoAgain | null; went_well: string | null; to_improve: string | null; summary: string | null
}
/** Everything the file says about one event in one year. */
export interface ImportEvent {
    key: string
    name: string
    year: number | null
    start_date: string | null
    end_date: string | null
    city: string | null
    country: string | null
    participation_type: ParticipationType | null
    owner: string | null
    package_name: string | null
    booth_number: string | null
    costs: ImportCost[]
    people: string[]
    /** Only when the rows name exactly one person: a stay belongs to a person. */
    stay: ImportStay | null
    /** Stays a document ties to a named person, by lower-cased name. */
    personStays?: Record<string, ImportStay>
    /** Where each person was named, by lower-cased name. */
    peopleSources?: Record<string, Source>
    /** For values read from a document: the words they came from. */
    evidence?: Evidence[]
    /** The document states these things without naming the event they are for. `name` is only a label: a person says which event it is. */
    unnamed?: boolean
    review: ImportReview
    sources: Source[]
    /** Things the person importing should know: values that could not be read or that disagree. */
    issues: string[]
}

/** The event name without its year: "HIMSS 2025" and "HIMSS" are the same event. */
export function baseName(name: string) {
    return name.replace(/\b(19|20)\d{2}\b/g, ' ').replace(/['’]\d{2}\b/g, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–—:,]+|[\s\-–—:,]+$/g, '').trim()
}
const nameKey = (name: string) => normalizeForMatch(baseName(name)).replace(/^the /, '').replace(/[^a-z0-9]+/g, ' ').trim()
/** Whether two names are the same event once years, case and punctuation are set aside. */
export const sameEventName = (a: string, b: string) => !!nameKey(a) && nameKey(a) === nameKey(b)

const emptyReview = (): ImportReview => ({ leads: null, meetings: null, pipeline: null, pipeline_currency: null, rating: null, go_again: null, went_well: null, to_improve: null, summary: null })

/**
 * Reads the mapped columns of every sheet and gathers the rows by event and year. The year
 * comes from its column, else the start date, the event name ("HIMSS 2025") or the sheet name
 * ("2025 Events"), in that order.
 */
export function readEvents(sheets: { sheet: RawSheet; columns: ColumnMap }[]): ImportEvent[] {
    const events = new Map<string, ImportEvent>()
    for (const { sheet, columns } of sheets) {
        const headerRow = headerRowIndex(sheet.rows)
        const header = sheet.rows[headerRow] ?? []
        const cols = Object.entries(columns).map(([i, field]) => ({ index: Number(i), field })).filter((c) => c.field !== 'ignore')
        const first = (row: Cell[], field: FieldKey): Cell => {
            for (const c of cols) if (c.field === field && text(row[c.index])) return row[c.index]
            return null
        }
        if (!cols.some((c) => c.field === 'event_name')) continue
        const sheetYear = parseYear(sheet.name)

        sheet.rows.slice(headerRow + 1).forEach((row, offset) => {
            const name = text(first(row, 'event_name'))
            if (!name || !/[\p{L}\d]/u.test(name)) return
            if (/^(total|subtotal|sum|grand total)\b/i.test(name)) return
            const source: Source = { sheet: sheet.name, row: headerRow + offset + 2 }
            const start = parseDate(first(row, 'start_date'))
            const year = parseYear(first(row, 'year')) ?? (start ? Number(start.slice(0, 4)) : null) ?? parseYear(first(row, 'start_date')) ?? parseYear(name) ?? sheetYear
            const key = `${nameKey(name)}|${year ?? ''}`
            let ev = events.get(key)
            if (!ev) {
                ev = {
                    key, name: baseName(name) || name, year, start_date: null, end_date: null, city: null, country: null, participation_type: null,
                    owner: null, package_name: null, booth_number: null, costs: [], people: [], stay: null, review: emptyReview(), sources: [], issues: [],
                }
                events.set(key, ev)
            }
            const event = ev
            event.sources.push(source)
            const at = `row ${source.row}`
            const note = (message: string) => { if (!event.issues.includes(message)) event.issues.push(message) }
            /** First stated value wins; a later row that says something else is reported, not merged. */
            const keep = <K extends keyof ImportEvent>(field: K, value: ImportEvent[K], label: string) => {
                if (value === null || value === '') return
                if (event[field] === null) event[field] = value
                else if (String(event[field]).toLowerCase() !== String(value).toLowerCase()) note(`${label}: ${at} says "${value}", an earlier row says "${event[field]}". The earlier value is used.`)
            }
            const keepReview = <K extends keyof ImportReview>(field: K, value: ImportReview[K], label: string) => {
                if (value === null || value === '') return
                if (event.review[field] === null) event.review[field] = value
                else if (event.review[field] !== value) note(`${label}: ${at} says "${value}", an earlier row says "${event.review[field]}". The earlier value is used.`)
            }
            const unread = (field: FieldKey, parsed: unknown, label: string) => {
                const raw = text(first(row, field))
                if (raw && !BLANK.test(raw) && parsed === null) note(`${label} "${raw}" (${at}) could not be read and is left out.`)
            }

            if (year === null) note('No year was found in the file for this event.')
            const rawStart = first(row, 'start_date')
            keep('start_date', start, 'Start date')
            if (text(rawStart) && !start && !/^\d{4}$/.test(text(rawStart))) note(`Start date "${text(rawStart)}" (${at}) is not a single clear date; only the year is used.`)
            const end = parseDate(first(row, 'end_date'))
            keep('end_date', end, 'End date')
            keep('city', text(first(row, 'city')) || null, 'City')
            keep('country', text(first(row, 'country')) || null, 'Country')
            const type = parseParticipation(first(row, 'participation_type'))
            keep('participation_type', type, 'How we took part')
            unread('participation_type', type, 'How we took part')
            keep('owner', text(first(row, 'owner')) || null, 'Owner')
            keep('package_name', text(first(row, 'package_name')) || null, 'Package')
            keep('booth_number', text(first(row, 'booth_number')) || null, 'Booth number')

            const rowCurrency = text(first(row, 'currency')).toUpperCase()
            const currency = /^[A-Z]{3}$/.test(rowCurrency) ? rowCurrency : null
            const vendor = text(first(row, 'vendor')) || null
            const addCost = (item: string, cell: Cell) => {
                const raw = text(cell)
                if (!raw || BLANK.test(raw)) return
                const parsed = parseAmount(cell)
                if (!parsed) return note(`${item} "${raw}" (${at}) is not a plain amount and is left out.`)
                // A zero in a tracker means nothing was spent: no cost line is added for it.
                if (parsed.amount === 0) return
                event.costs.push({ item: item.slice(0, 300), amount: parsed.amount, currency: parsed.currency ?? currency, vendor, source })
            }
            for (const c of cols) {
                if (c.field === 'cost') addCost(text(header[c.index]) || 'Cost', row[c.index])
                if (c.field === 'cost_amount') addCost(text(first(row, 'cost_item')) || text(header[c.index]) || 'Cost', row[c.index])
            }

            for (const person of splitPeople(first(row, 'attendees'))) {
                if (!event.people.some((p) => p.toLowerCase() === person.toLowerCase())) event.people.push(person)
            }
            const peopleCell = text(first(row, 'attendees'))
            if (peopleCell && /^\d+$/.test(peopleCell)) note(`"${peopleCell}" people (${at}) is a head-count without names; nobody is added for it.`)

            const hotel = text(first(row, 'hotel_name'))
            const lodging = parseAmount(first(row, 'lodging_total'))
            unread('lodging_total', lodging, 'Lodging total')
            if (hotel || lodging) {
                const stay: ImportStay = {
                    hotel_name: hotel, check_in: parseDate(first(row, 'check_in')), check_out: parseDate(first(row, 'check_out')),
                    total: lodging && lodging.amount > 0 ? lodging.amount : null, currency: lodging?.currency ?? currency,
                }
                if (stay.check_in && stay.check_out && stay.check_out <= stay.check_in) { stay.check_out = null; note(`Check-out (${at}) is not after check-in and is left out.`) }
                if (!event.stay) event.stay = stay
                else if (stay.total !== null) {
                    // A second lodging line for the same event cannot be tied to one person's stay.
                    event.costs.push({ item: hotel ? `Lodging – ${hotel}` : 'Lodging', amount: stay.total, currency: stay.currency, vendor: hotel || null, source })
                }
            }

            const leads = parseCount(first(row, 'leads'))
            keepReview('leads', leads, 'Leads'); unread('leads', leads, 'Leads')
            const meetings = parseCount(first(row, 'meetings'))
            keepReview('meetings', meetings, 'Meetings'); unread('meetings', meetings, 'Meetings')
            const pipeline = parseAmount(first(row, 'pipeline'))
            unread('pipeline', pipeline, 'Pipeline value')
            if (pipeline && event.review.pipeline === null) { event.review.pipeline = pipeline.amount; event.review.pipeline_currency = pipeline.currency ?? currency }
            const rating = parseRating(first(row, 'rating'))
            keepReview('rating', rating, 'Rating'); unread('rating', rating, 'Rating')
            const again = parseGoAgain(first(row, 'go_again'))
            keepReview('go_again', again, 'Go again'); unread('go_again', again, 'Go again')
            keepReview('went_well', text(first(row, 'went_well')).slice(0, 4000) || null, 'What went well')
            keepReview('to_improve', text(first(row, 'to_improve')).slice(0, 4000) || null, 'What to improve')
            keepReview('summary', text(first(row, 'notes')).slice(0, 4000) || null, 'Notes')
        })
    }

    for (const event of events.values()) {
        // A stay belongs to one person. With several people (or none) the hotel bill is a cost line instead.
        if (event.stay && event.people.length !== 1) {
            const { hotel_name, total, currency } = event.stay
            if (total !== null) event.costs.push({ item: hotel_name ? `Lodging – ${hotel_name}` : 'Lodging', amount: total, currency, vendor: hotel_name || null, source: event.sources[0] })
            else if (hotel_name) event.issues.push(`Hotel "${hotel_name}" has no amount and no single guest, so it is not imported.`)
            event.stay = null
        } else if (event.stay && !event.stay.hotel_name) {
            event.stay.hotel_name = 'Hotel not named'
        }
    }
    return [...events.values()]
}

// ------------------------------------------------- matching the library --

export interface LibraryEdition { id: string; name: string; year: number }
export interface LibrarySeries { id: string; name: string; aliases: string[]; editions: LibraryEdition[] }
export interface EventMatch {
    /** "exact": the same name or a known alias. "likely": similar wording, to be confirmed by a person. */
    confidence: 'exact' | 'likely' | 'none'
    series: LibrarySeries | null
    edition: LibraryEdition | null
    /** Other library events with similar names, best first. */
    candidates: LibrarySeries[]
}

const STOP = new Set(['the', 'and', 'of', 'for', 'in', 'on', 'at', 'a', 'an', 'annual', 'conference', 'summit', 'expo', 'show', 'world', 'global', 'international', 'meeting', 'forum', 'congress', 'exhibition'])
const tokens = (name: string) => new Set(nameKey(name).split(' ').filter((w) => w.length > 1 && !STOP.has(w)))

function similarity(a: string, b: string) {
    const ta = tokens(a), tb = tokens(b)
    if (!ta.size || !tb.size) return 0
    let shared = 0
    for (const t of ta) if (tb.has(t)) shared++
    return shared / (ta.size + tb.size - shared)
}

/** Finds the library event a tracker row is about. Only an exact name or alias is trusted without a person confirming. */
export function matchEvent(event: Pick<ImportEvent, 'name' | 'year'>, library: LibrarySeries[]): EventMatch {
    const wanted = new Set([nameKey(event.name), ...eventNameVariants(event.name).map((v) => v.replace(/[^a-z0-9]+/g, ' ').trim())].filter(Boolean))
    const scored = library.map((series) => {
        const own = new Set([nameKey(series.name), ...eventNameVariants(series.name, series.aliases).map((v) => v.replace(/[^a-z0-9]+/g, ' ').trim()), ...series.aliases.map(nameKey)].filter(Boolean))
        const exact = [...wanted].some((w) => own.has(w))
        return { series, exact, score: exact ? 1 : Math.max(similarity(event.name, series.name), ...series.aliases.map((a) => similarity(event.name, a)), 0) }
    }).filter((s) => s.exact || s.score >= 0.5).sort((a, b) => Number(b.exact) - Number(a.exact) || b.score - a.score || a.series.name.localeCompare(b.series.name))

    const exact = scored.filter((s) => s.exact)
    const best = exact.length === 1 ? exact[0] : exact.length === 0 ? scored[0] : null
    const series = best?.series ?? null
    const sameYear = series && event.year !== null ? series.editions.filter((e) => e.year === event.year) : []
    return {
        // Two library events that both answer to the name: a person must choose.
        confidence: exact.length === 1 ? 'exact' : series ? 'likely' : 'none',
        series,
        // Two editions in one year (a London and a New York edition) cannot be told apart by year.
        edition: sameYear.length === 1 ? sameYear[0] : null,
        candidates: scored.map((s) => s.series).filter((s) => s.id !== series?.id).slice(0, 5),
    }
}

// --------------------------------------------- what an import will write --

export type Target =
    | { kind: 'edition'; seriesId: string; editionId: string }
    | { kind: 'new_edition'; seriesId: string }
    | { kind: 'new_series' }
    | { kind: 'skip' }

/** The first target to offer. Only an exact match is chosen for the person; the rest they confirm. */
export function defaultTarget(event: ImportEvent, match: EventMatch): Target | null {
    if (match.confidence !== 'exact' || !match.series) return null
    return seriesTarget(match.series, event.year)
}

/**
 * Where a year of a known library event goes: its edition that year, or a new edition when the
 * library has none. Null when the year is unknown or two editions share it (a person chooses).
 */
export function seriesTarget(series: LibrarySeries, year: number | null): Target | null {
    if (year === null) return null
    const same = series.editions.filter((e) => e.year === year)
    if (same.length === 1) return { kind: 'edition', seriesId: series.id, editionId: same[0].id }
    return same.length ? null : { kind: 'new_edition', seriesId: series.id }
}

export interface PlanOptions {
    /** Used for amounts that do not state a currency. Chosen by the person importing, never guessed. */
    currency: string | null
    fileName: string
    today: string
    /** When the file and the record disagree on how the company took part: true takes the file's. */
    useFileType: boolean
}
export interface ImportItem {
    edition_id: string | null
    new_edition: { series_id: string | null; series_name: string; name: string; year: number; start_date: string | null; end_date: string | null; city: string | null; country: string | null } | null
    participation_type: ParticipationType | null
    set_type: boolean
    stage: 'initial' | 'completed'
    owner_names: string | null
    package_name: string | null
    booth_number: string | null
    costs: { item: string; amount: number; currency: string; vendor: string | null; notes: string }[]
    attendees: { name: string; role: 'attendee'; status: 'attended' | 'planned'; notes: string; stay: { hotel_name: string; check_in: string | null; check_out: string | null; total_minor: number | null; currency: string; notes: string } | null }[]
    review: { rating: number | null; go_again: GoAgain | null; leads_captured: number | null; meetings_held: number | null; pipeline_minor: number | null; currency: string; went_well: string | null; to_improve: string | null; summary: string | null } | null
}
export interface Plan {
    /** Null while something still has to be decided; `blockers` says what. */
    item: ImportItem | null
    blockers: string[]
    newCosts: number
    duplicateCosts: number
    newPeople: number
    knownPeople: number
    stay: boolean
    stays: number
    reviewFields: number
    /** The record says one thing, the file another. */
    typeConflict: { current: ParticipationType; file: ParticipationType } | null
    /** Placeholder rows on this event that the import will replace. */
    replacesDemo: boolean
    writesNothing: boolean
}

const minor = (amount: number) => Math.round(amount * 100)

/**
 * Works out what importing one event would add, given what is already recorded. Nothing
 * recorded is overwritten: identical costs and known people are skipped, and a review only
 * has its empty fields filled.
 */
export function planEvent(
    event: ImportEvent,
    target: Target | null,
    chosenType: ParticipationType | null,
    series: LibrarySeries | null,
    existing: HistoryParticipation | null,
    options: PlanOptions,
): Plan {
    const blockers: string[] = []
    const plan: Plan = { item: null, blockers, newCosts: 0, duplicateCosts: 0, newPeople: 0, knownPeople: 0, stay: false, stays: 0, reviewFields: 0, typeConflict: null, replacesDemo: false, writesNothing: false }
    if (!target) blockers.push('Choose the library event this row is about, or skip it.')
    if (target?.kind === 'skip') return { ...plan, writesNothing: true }
    if (event.year === null && target?.kind !== 'edition') blockers.push('Enter the year.')
    // There is no event name to add to the library: the document gave none.
    if (event.unnamed && target?.kind === 'new_series') blockers.push('Choose the library event this document is about.')

    const type = event.participation_type ?? chosenType
    if (!existing && !type) blockers.push('Say how the company took part.')
    if (existing && event.participation_type && event.participation_type !== existing.participation_type) {
        plan.typeConflict = { current: existing.participation_type, file: event.participation_type }
    }

    // A document's source names its own file, so several documents read together are each cited correctly.
    const source = (s: Source | undefined) => (!s ? `Imported from ${options.fileName}` : s.label ? `Imported from ${s.sheet} (${s.label})` : `Imported from ${options.fileName} (${s.sheet}, row ${s.row})`).slice(0, 1900)
    const real = { costs: (existing?.costs ?? []).filter((c) => !c.is_demo), people: (existing?.attendees ?? []).filter((a) => !a.is_demo), review: existing?.review && !existing.review.is_demo ? existing.review : null }

    const costs: ImportItem['costs'] = []
    for (const cost of event.costs) {
        const currency = cost.currency ?? options.currency
        if (!currency) { if (!blockers.includes('Choose the currency of the amounts in this file.')) blockers.push('Choose the currency of the amounts in this file.'); continue }
        const same = (c: { item: string; amount: number; currency: string }) => c.item.trim().toLowerCase() === cost.item.trim().toLowerCase() && minor(Number(c.amount)) === minor(cost.amount) && c.currency === currency
        if (real.costs.some(same) || costs.some(same)) { plan.duplicateCosts++; continue }
        costs.push({ item: cost.item, amount: cost.amount, currency, vendor: cost.vendor, notes: source(cost.source) })
    }
    plan.newCosts = costs.length

    const lastDay = event.end_date ?? event.start_date ?? (event.year !== null ? `${event.year}-12-31` : null)
    const past = !!lastDay && lastDay < options.today
    const attendees: ImportItem['attendees'] = []
    for (const name of event.people) {
        const known = real.people.find((a) => a.name.trim().toLowerCase() === name.toLowerCase())
        let stay: ImportItem['attendees'][number]['stay'] = null
        const theirs = event.personStays?.[name.toLowerCase()] ?? event.stay
        if (theirs && !(known?.stays ?? []).some((s) => s.hotel_name.trim().toLowerCase() === theirs.hotel_name.toLowerCase() && s.check_in === theirs.check_in)) {
            const currency = theirs.currency ?? options.currency
            if (theirs.total !== null && !currency) { if (!blockers.includes('Choose the currency of the amounts in this file.')) blockers.push('Choose the currency of the amounts in this file.') }
            else {
                stay = { hotel_name: theirs.hotel_name, check_in: theirs.check_in, check_out: theirs.check_out, total_minor: theirs.total === null ? null : minor(theirs.total), currency: currency ?? 'USD', notes: source(theirs.source ?? event.sources[0]) }
                plan.stays++
                plan.stay = true
            }
        }
        if (known) { plan.knownPeople++; if (!stay) continue } else plan.newPeople++
        attendees.push({ name, role: 'attendee', status: past ? 'attended' : 'planned', notes: source(event.peopleSources?.[name.toLowerCase()] ?? event.sources[0]), stay })
    }

    const r = event.review
    let review: ImportItem['review'] = null
    const fill = <T,>(current: T | null | undefined, value: T | null): T | null => {
        if (value === null || (current !== null && current !== undefined)) return null
        plan.reviewFields++
        return value
    }
    const pipelineCurrency = r.pipeline_currency ?? options.currency
    if (r.pipeline !== null && !pipelineCurrency && !blockers.includes('Choose the currency of the amounts in this file.')) blockers.push('Choose the currency of the amounts in this file.')
    const candidate = {
        rating: fill(real.review?.rating, r.rating), go_again: fill(real.review?.go_again, r.go_again),
        leads_captured: fill(real.review?.leads_captured, r.leads), meetings_held: fill(real.review?.meetings_held, r.meetings),
        pipeline_minor: pipelineCurrency ? fill(real.review?.pipeline_minor, r.pipeline === null ? null : minor(r.pipeline)) : null,
        currency: pipelineCurrency ?? real.review?.currency ?? 'USD',
        went_well: fill(real.review?.went_well, r.went_well), to_improve: fill(real.review?.to_improve, r.to_improve), summary: fill(real.review?.summary, r.summary),
    }
    if (plan.reviewFields > 0) review = candidate

    plan.replacesDemo = !!existing && (costs.length + attendees.length > 0 || !!review)
        && (existing.costs.some((c) => c.is_demo) || existing.attendees.some((a) => a.is_demo) || !!existing.review?.is_demo)
    const setType = !!plan.typeConflict && options.useFileType
    const fillsRecord = !!existing && ((!existing.package_name && !!event.package_name) || (!existing.booth_number && !!event.booth_number))
    plan.writesNothing = !!existing && !costs.length && !attendees.length && !review && !setType && !fillsRecord
    if (blockers.length || !target) return plan

    const finalType = existing ? (setType ? event.participation_type : null) : type
    const tookPart = !!finalType && TOOK_PART.includes(finalType)
    plan.item = {
        edition_id: target.kind === 'edition' ? target.editionId : null,
        new_edition: target.kind === 'edition' ? null : {
            series_id: target.kind === 'new_edition' ? target.seriesId : null,
            series_name: target.kind === 'new_edition' ? (series?.name ?? event.name) : event.name,
            name: `${target.kind === 'new_edition' ? (series?.name ?? event.name) : event.name} ${event.year}`,
            year: event.year!, start_date: event.start_date, end_date: event.end_date, city: event.city, country: event.country,
        },
        participation_type: finalType,
        set_type: setType,
        stage: past && tookPart ? 'completed' : 'initial',
        // A record of taking part needs an owner; the tracker's own words, else the people who went.
        owner_names: event.owner ?? (event.people.length ? event.people.join(', ').slice(0, 300) : (!existing && tookPart) || setType ? 'Not assigned' : null),
        package_name: event.package_name,
        booth_number: event.booth_number,
        costs, attendees, review,
    }
    return plan
}
