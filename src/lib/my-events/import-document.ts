import { dateInQuote, locateQuote, normalizeForMatch, numberInQuote } from '@/lib/atlas/extraction'
import type { ParticipationType } from '@/lib/atlas/types'
import { baseName, parseDate, parseParticipation, splitPeople, type Evidence, type ImportEvent, type ImportStay, type Source } from '@/lib/my-events/import'

// Importing a company's event history from a document: an invoice, an expense report, a
// post-show report, an email thread. Unlike a spreadsheet there are no cells to read, so the
// model proposes each value together with the words it came from, and `verifyDocumentEvents`
// keeps a value only when those words are in the document and state it: the number is in the
// quote, the date is in the quote, the name is in the quote. Everything else is dropped and
// counted. The person importing sees every quote before anything is written.

/** What is sent to the model. Longer documents are cut here and reported as partly read. */
export const MAX_IMPORT_DOCUMENT_CHARS = 60_000
export const MAX_IMPORT_DOCUMENT_BYTES = 4 * 1024 * 1024

const TYPES = ['sponsor', 'exhibitor', 'attendee', 'speaker', 'watching', 'declined', 'withdrawn'] as const

const nul = (type: string) => ({ type: [type, 'null'] })
const obj = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false })
const quoted = (value: unknown) => ({ anyOf: [obj({ value, quote: { type: 'string' } }), { type: 'null' }] })

/** Strict output: every key present, null when the document does not say. */
export const DOCUMENT_RESPONSE_SCHEMA = obj({
    summary: nul('string'),
    events: {
        type: 'array',
        items: obj({
            name: { type: 'string' },
            name_quote: { type: 'string' },
            year: nul('integer'),
            start_date: quoted({ type: 'string' }),
            end_date: quoted({ type: 'string' }),
            participation: quoted({ type: 'string', enum: [...TYPES] }),
            costs: { type: 'array', items: obj({ item: { type: 'string' }, amount: { type: 'number' }, currency: nul('string'), vendor: nul('string'), quote: { type: 'string' } }) },
            people: { type: 'array', items: obj({ name: { type: 'string' }, quote: { type: 'string' } }) },
            stays: {
                type: 'array',
                items: obj({ hotel_name: { type: 'string' }, guest: nul('string'), check_in: nul('string'), check_out: nul('string'), total: nul('number'), currency: nul('string'), quote: { type: 'string' } }),
            },
            leads: quoted({ type: 'integer' }),
            meetings: quoted({ type: 'integer' }),
            pipeline: { anyOf: [obj({ value: { type: 'number' }, currency: nul('string'), quote: { type: 'string' } }), { type: 'null' }] },
            went_well: nul('string'),
            to_improve: nul('string'),
            notes: nul('string'),
        }),
    },
})

export function buildDocumentPrompt(input: { fileName: string; text: string }) {
    return [
        {
            role: 'system' as const,
            content: [
                "You read a document from a company's own files about trade shows and conferences it went to or considered: an invoice, an expense report, a post-show report, a budget, an email thread.",
                "Extract what the document says about the company's part in each event: what it paid, who went, where they stayed, and what came of it. One entry per event and year.",
                'A document is often about one event and mentions others in passing ("next we will attend RSNA 2025", "we declined to sponsor X"). Each event mentioned that way is its own entry, with whatever little is stated about it.',
                'Return JSON only. Every "quote" is copied verbatim from the document: the exact words that state the value, 3 to 300 characters. Never write a quote in your own words.',
                'Only include a value the document states. Never guess, estimate, add up, convert or fill in from general knowledge. Use null, or an empty list, for anything not stated.',
                'name: the event as the document names it. name_quote: words from the document that contain that name. year: only when the document states the year of that event.',
                'start_date / end_date: YYYY-MM-DD, only when the day, month and year are all written.',
                'participation: how the company took part (sponsor, exhibitor, attendee, speaker, watching, declined, withdrawn), with the words that say so.',
                'costs: money the company spent or was invoiced for this event, one entry per line item. item is a short name for it in the document\'s own words. amount is a plain number. The quote must contain that amount. Leave out totals and subtotals that add up other lines, budgets, estimates and quotes not yet accepted.',
                'currency: a three-letter ISO code, only when that code is written in the quote. A "$" or "€" sign is not a code: use null.',
                "people: people from the company who went or are going, by name. Not the organizer's staff, vendors or customers. The quote must contain the name.",
                'stays: hotel stays, one entry per room. guest is the one person who stayed, or null when the room was shared or nobody is named. Dates as YYYY-MM-DD when written in full, and the total paid when stated in the quote.',
                'leads, meetings: counts the document states as results of the event. pipeline: the value of opportunities attributed to the event.',
                'went_well, to_improve, notes: passages copied verbatim from the document (up to 600 characters each) about what worked at this event, what to change, and its overall outcome. Do not summarize, and do not put text about other events here.',
                'summary: one plain sentence on what kind of document this is.',
            ].join('\n'),
        },
        { role: 'user' as const, content: `File name: ${input.fileName}\n\nDocument text:\n${input.text}` },
    ]
}

const str = (v: unknown, max = 600) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
/** The model is asked for YYYY-MM-DD but sometimes copies the date as written ("March 2, 2025"); both are read. */
const isoDate = (v: unknown) => (typeof v === 'string' ? parseDate(v.trim()) : null)
const short = (quote: string) => (quote.length > 160 ? `${quote.slice(0, 160)}…` : quote)
const has = (haystack: string, needle: string) => normalizeForMatch(haystack).includes(normalizeForMatch(needle))

/** An ISO currency code counts only when it is written, as a code, in the words quoted. */
function writtenCurrency(code: unknown, quote: string) {
    return typeof code === 'string' && /^[A-Z]{3}$/.test(code) && new RegExp(`(?<![A-Za-z])${code}(?![A-Za-z])`).test(quote) ? code : null
}

const COUNT_WORDS = { leads: /lead|scan|contact|prospect|badge/i, meetings: /meeting|demo|appointment|conversation/i }

export interface DocumentReading { events: ImportEvent[]; dropped: number; summary: string | null }

/**
 * Turns the model's answer into import events, keeping only what the document itself supports.
 * `dropped` counts every proposed value that was left out.
 */
export function verifyDocumentEvents(raw: unknown, documentText: string, fileName: string): DocumentReading {
    const data = (raw && typeof raw === 'object' ? raw : {}) as { summary?: unknown; events?: unknown }
    const list = Array.isArray(data.events) ? data.events.slice(0, 60) : []
    const events = new Map<string, ImportEvent>()
    let dropped = 0

    for (const entry of list as Record<string, any>[]) {
        if (!entry || typeof entry !== 'object') { dropped++; continue }
        const name = str(entry.name, 300)
        const nameQuote = str(entry.name_quote)
        const named = name && nameQuote ? locateQuote(nameQuote, documentText) : null
        // The event must be named in the document, in the words quoted for it.
        // (Years are set aside on both sides: "HIMSS 2025 Global Health Conference" names "HIMSS Global Health Conference".)
        if (!name || !nameQuote || !named || !has(baseName(nameQuote), baseName(name) || name)) { dropped++; continue }

        const evidence: Evidence[] = []
        const issues: string[] = []
        const at = (quote: string, page: number | null): Source => ({ sheet: fileName, row: 0, label: `${page ? `page ${page}: ` : ''}"${short(quote)}"` })
        /** A quote that is in the document, or null (and one more dropped value). */
        const located = (quote: unknown) => {
            const q = str(quote)
            const found = q ? locateQuote(q, documentText) : null
            if (!found) dropped++
            return found
        }
        const keepDate = (field: { value?: unknown; quote?: unknown } | null | undefined, label: string) => {
            if (!field) return null
            const value = isoDate(field.value)
            const found = located(field.quote)
            if (!found) return null
            if (!value || !dateInQuote(value, found.quote)) { dropped++; return null }
            evidence.push({ label: `${label}: ${value}`, ...found })
            return value
        }

        const start = keepDate(entry.start_date, 'Starts')
        let end = keepDate(entry.end_date, 'Ends')
        if (start && end && end < start) { end = null; dropped++ }

        // The year is taken from what is written: the dates, else the words naming the event.
        const stated = Number.isInteger(entry.year) && entry.year >= 1990 && entry.year <= 2200 ? (entry.year as number) : null
        const inName = nameQuote.match(/\b((?:19|20)\d{2})\b/)
        const year = start ? Number(start.slice(0, 4)) : inName ? Number(inName[1]) : stated !== null && new RegExp(`\\b${stated}\\b`).test(documentText) ? stated : null
        if (stated !== null && year === null) dropped++
        if (year === null) issues.push('No year was found in the file for this event.')
        else if (!start && !inName) issues.push(`The year ${year} is written in the document but not next to the event's name. Check it is the right year.`)

        let participation: ParticipationType | null = null
        if (entry.participation) {
            const found = located(entry.participation.quote)
            // The words quoted must themselves say it: "Gold sponsor" for sponsor.
            if (found && parseParticipation(found.quote) === entry.participation.value) {
                participation = entry.participation.value as ParticipationType
                evidence.push({ label: `How we took part: ${participation}`, ...found })
            } else if (found) dropped++
        }

        const key = `${normalizeForMatch(baseName(name) || name).replace(/[^a-z0-9]+/g, ' ').trim()}|${year ?? ''}`
        let event = events.get(key)
        if (!event) {
            event = {
                key, name: baseName(name) || name, year, start_date: null, end_date: null, city: null, country: null, participation_type: null, owner: null,
                package_name: null, booth_number: null, costs: [], people: [], stay: null, personStays: {}, peopleSources: {}, evidence: [],
                review: { leads: null, meetings: null, pipeline: null, pipeline_currency: null, rating: null, go_again: null, went_well: null, to_improve: null, summary: null },
                sources: [], issues: [],
            }
            events.set(key, event)
        }
        const ev = event
        ev.sources.push(at(named.quote, named.page))
        ev.start_date ??= start
        ev.end_date ??= end
        ev.participation_type ??= participation
        for (const issue of issues) if (!ev.issues.includes(issue)) ev.issues.push(issue)

        for (const cost of Array.isArray(entry.costs) ? entry.costs.slice(0, 80) : []) {
            const item = str(cost?.item, 300)
            const amount = typeof cost?.amount === 'number' && Number.isFinite(cost.amount) && cost.amount > 0 && cost.amount < 1e10 ? Math.round(cost.amount * 100) / 100 : null
            const found = located(cost?.quote)
            if (!found) continue
            if (!item || amount === null || !numberInQuote(amount, found.quote)) { dropped++; continue }
            // The same line proposed twice is one cost.
            if (ev.costs.some((c) => c.item.toLowerCase() === item.toLowerCase() && c.amount === amount && c.source.label === at(found.quote, found.page).label)) continue
            const vendor = str(cost.vendor, 300)
            ev.costs.push({ item, amount, currency: writtenCurrency(cost.currency, found.quote), vendor: vendor && has(documentText, vendor) ? vendor : null, source: at(found.quote, found.page) })
            evidence.push({ label: `Cost: ${item} — ${amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, ...found })
        }

        const addPerson = (personName: string, source: Source) => {
            const existing = ev.people.find((p) => p.toLowerCase() === personName.toLowerCase())
            if (existing) return existing
            ev.people.push(personName)
            ev.peopleSources![personName.toLowerCase()] = source
            return personName
        }
        for (const person of Array.isArray(entry.people) ? entry.people.slice(0, 60) : []) {
            const personName = str(person?.name, 200)
            const found = located(person?.quote)
            if (!found) continue
            if (!personName || !/\p{L}/u.test(personName) || !has(found.quote, personName)) { dropped++; continue }
            if (!ev.people.some((p) => p.toLowerCase() === personName.toLowerCase())) evidence.push({ label: `Went: ${personName}`, ...found })
            addPerson(personName, at(found.quote, found.page))
        }

        for (const stay of Array.isArray(entry.stays) ? entry.stays.slice(0, 40) : []) {
            const hotel = str(stay?.hotel_name, 200)
            const found = located(stay?.quote)
            if (!found) continue
            if (!hotel || !has(documentText, hotel)) { dropped++; continue }
            const total = typeof stay.total === 'number' && stay.total > 0 && numberInQuote(stay.total, found.quote) ? Math.round(stay.total * 100) / 100 : null
            if (typeof stay.total === 'number' && total === null) dropped++
            const date = (v: unknown) => { const d = isoDate(v); if (v && (!d || !dateInQuote(d, found.quote))) { dropped++; return null } return d }
            const checkIn = date(stay.check_in)
            let checkOut = date(stay.check_out)
            if (checkIn && checkOut && checkOut <= checkIn) { checkOut = null; dropped++ }
            const guest = str(stay.guest, 200)
            const source = at(found.quote, found.page)
            const record: ImportStay = { hotel_name: hotel, check_in: checkIn, check_out: checkOut, total, currency: writtenCurrency(stay.currency, found.quote), source }
            // A stay belongs to one person. With a single named guest (named in the quote) it is theirs;
            // a shared room cannot be given to either guest.
            const guests = guest ? splitPeople(guest) : []
            if (guests.length === 1 && has(found.quote, guests[0])) {
                const who = addPerson(guests[0], source)
                if (!ev.personStays![who.toLowerCase()]) {
                    ev.personStays![who.toLowerCase()] = record
                    evidence.push({ label: `Stay: ${who} at ${hotel}${total !== null ? ` — ${total.toLocaleString('en-US', { minimumFractionDigits: 2 })}` : ''}`, ...found })
                    continue
                }
            }
            // Otherwise the bill is recorded as a cost; a hotel with no guest and no amount says nothing to record.
            if (total !== null) {
                ev.costs.push({ item: `Lodging – ${hotel}`, amount: total, currency: record.currency, vendor: hotel, source })
                evidence.push({ label: `Cost: Lodging – ${hotel} — ${total.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, ...found })
            } else dropped++
        }

        for (const field of ['leads', 'meetings'] as const) {
            const proposed = entry[field]
            if (!proposed) continue
            const found = located(proposed.quote)
            if (!found) continue
            const value = Number.isInteger(proposed.value) && proposed.value >= 0 ? (proposed.value as number) : null
            if (value === null || !numberInQuote(value, found.quote) || !COUNT_WORDS[field].test(found.quote)) { dropped++; continue }
            if (ev.review[field] === null) { ev.review[field] = value; evidence.push({ label: `${field === 'leads' ? 'Leads' : 'Meetings'}: ${value}`, ...found }) }
        }
        if (entry.pipeline) {
            const found = located(entry.pipeline.quote)
            const value = typeof entry.pipeline.value === 'number' && entry.pipeline.value >= 0 ? entry.pipeline.value : null
            if (found && (value === null || !numberInQuote(value, found.quote))) dropped++
            else if (found && value !== null && ev.review.pipeline === null) {
                ev.review.pipeline = Math.round(value * 100) / 100
                ev.review.pipeline_currency = writtenCurrency(entry.pipeline.currency, found.quote)
                evidence.push({ label: `Pipeline: ${ev.review.pipeline.toLocaleString('en-US')}`, ...found })
            }
        }
        // Passages are the document's own words, or they are not kept.
        for (const [field, target, label] of [['went_well', 'went_well', 'Went well'], ['to_improve', 'to_improve', 'To improve'], ['notes', 'summary', 'Notes']] as const) {
            const passage = str(entry[field], 600)
            if (!passage) continue
            const found = locateQuote(passage, documentText)
            if (!found) { dropped++; continue }
            if (ev.review[target] === null) { ev.review[target] = found.quote; evidence.push({ label, ...found }) }
        }
        ev.evidence!.push(...evidence)
    }

    return { events: [...events.values()], dropped, summary: str(data.summary, 400) }
}
