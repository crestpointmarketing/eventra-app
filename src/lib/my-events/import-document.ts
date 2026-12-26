import { dateInQuote, locateQuote, normalizeForMatch, numberInQuote } from '@/lib/atlas/extraction'
import type { ParticipationType } from '@/lib/atlas/types'
import { baseName, parseDate, parseParticipation, sameEventName, splitPeople, type Evidence, type ImportEvent, type ImportStay, type Source } from '@/lib/my-events/import'

// Importing a company's event history from a document: an invoice, an expense report, a
// post-show report, an email thread. Unlike a spreadsheet there are no cells to read, so the
// model proposes each value together with the words it came from, and `verifyDocumentEvents`
// keeps a value only when those words are in the document and state it: the number is in the
// quote, the date is in the quote, the name is in the quote. Everything else is dropped and
// counted. The person importing sees every quote before anything is written.

/** What is sent to the model. Longer documents are cut here and reported as partly read. */
export const MAX_IMPORT_DOCUMENT_CHARS = 60_000
export const MAX_IMPORT_DOCUMENT_BYTES = 4 * 1024 * 1024
/** How many documents can be read and reviewed together. Each one is a separate AI request. */
export const MAX_IMPORT_DOCUMENTS = 5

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
                items: obj({ hotel_name: { type: 'string' }, guest: nul('string'), guest_quote: nul('string'), check_in: nul('string'), check_out: nul('string'), total: nul('number'), total_quote: nul('string'), currency: nul('string'), quote: { type: 'string' } }),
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

export function buildDocumentPrompt(input: { fileName: string; text: string; assumedEvent?: string | null }) {
    return [
        {
            role: 'system' as const,
            content: [
                "You read a document from a company's own files about trade shows and conferences it went to or considered: an invoice, an expense report, a post-show report, a budget, an email thread.",
                "Extract what the document says about the company's part in each event: what it paid, who went, where they stayed, and what came of it. One entry per event and year.",
                'A document is often about one event and mentions others in passing ("next we will attend RSNA 2025", "we declined to sponsor X"). Each event mentioned that way is its own entry, with whatever little is stated about it.',
                'Return JSON only. Every "quote" is copied verbatim from the document: the exact words that state the value, 3 to 300 characters. Never write a quote in your own words.',
                'Only include a value the document states. Never guess, estimate, add up, convert or fill in from general knowledge. Use null, or an empty list, for anything not stated.',
                'name: the event as the document names it. A hotel, a vendor or a city is not an event. name_quote: words from the document that contain that name. year: only when the document states the year of that event. A number in an invoice or folio reference is not a year.',
                'start_date / end_date: the dates of the event itself, as YYYY-MM-DD, only when the day, month and year are all written. The date of an invoice, a booking, a hotel stay or a flight is not a date of the event.',
                'participation: how the company took part (sponsor, exhibitor, attendee, speaker, watching, declined, withdrawn), with the words that say so.',
                'costs: money the company spent or was invoiced for this event, one entry per line item. item is a short name for it in the document\'s own words. amount is a plain number. The quote must contain that amount. Leave out totals and subtotals that add up other lines, budgets, estimates and quotes not yet accepted. Do not list the nightly charges, fees and taxes of a hotel bill as costs: a hotel bill is one stay, with its total.',
                'currency: a three-letter ISO code, only when that code is written in the quote. A "$" or "€" sign is not a code: use null.',
                "people: people from the company who went or are going, by name. Not the organizer's staff, vendors or customers, and not someone who is only the addressee of an invoice or who booked, approved or paid. The quote must contain the name.",
                'stays: hotel stays, one entry per room. quote: the words that name the hotel or the guest of that stay. guest is the one person who stayed and guest_quote the words that name them as the guest, or both null when the room was shared or nobody is named. Dates as YYYY-MM-DD when written in full. total is the whole amount paid for that stay, and total_quote the words that state it, which may stand elsewhere on the page than quote; both null when no total is written.',
                'leads, meetings: counts the document states as results of the event. pipeline: the value of opportunities attributed to the event.',
                'went_well, to_improve, notes: passages copied verbatim from the document (up to 600 characters each) about what worked at this event, what to change, and its overall outcome. Do not summarize, and do not put text about other events here.',
                'summary: one plain sentence on what kind of document this is.',
                'What the document states belongs under an event only when the document says it is for that event. Never attach an invoice, a receipt or a hotel bill to an event the document merely mentions.',
                // A hotel folio or a receipt often names no event at all; the person uploading can say which event it is for.
                ...(!input.assumedEvent ? ['When the document does not name the event its content is for, put that content in one entry with an empty name and an empty name_quote. A person will say which event it is.'] : []),
                ...(input.assumedEvent ? [
                    `The person uploading this document says it is about the event ${JSON.stringify(input.assumedEvent)}.`,
                    'Whatever the document states about the company\'s part in an event without naming one (a hotel folio, a receipt, an invoice) belongs to that event: use exactly that name, and as name_quote the words of the document that name the event, or an empty string when it is not named.',
                    'This changes nothing else: every value still needs its verbatim quote, the year is still only what the document states, and events the document names that are different events stay separate entries.',
                ] : []),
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

/** Words that say an amount was not spent: an estimate or an offer is not a cost. */
const NOT_SPENT = /\b(estimate[sd]?|not (?:yet )?(?:accepted|approved|confirmed|signed)|pending approval|proposed|proposal|placeholder|budgeted|budget (?:of|for|estimate)|forecast(?:ed)?)\b/i

const COUNT_WORDS = { leads: /lead|scan|contact|prospect|badge/i, meetings: /meeting|demo|appointment|conversation/i }

export interface DocumentReading { events: ImportEvent[]; dropped: number; summary: string | null }

/** What makes two entries the same event and year. */
const eventKey = (name: string, year: number | null) => `${normalizeForMatch(baseName(name) || name).replace(/[^a-z0-9]+/g, ' ').trim()}|${year ?? ''}`

/**
 * Turns the model's answer into import events, keeping only what the document itself supports.
 * `dropped` counts every proposed value that was left out.
 *
 * `assumedEvent` is the event the person importing said the document is about (they opened the
 * import from that event's page). Only for that one event may an entry stand without the document
 * naming it; its values are checked like any other, and its year is never assumed.
 */
export function verifyDocumentEvents(raw: unknown, documentText: string, fileName: string, assumedEvent: string | null = null): DocumentReading {
    const data = (raw && typeof raw === 'object' ? raw : {}) as { summary?: unknown; events?: unknown }
    const list = Array.isArray(data.events) ? data.events.slice(0, 60) : []
    const events = new Map<string, ImportEvent>()
    /** Entries the document does not name. One with nothing in it says nothing at all. */
    const loose = new Set<ImportEvent>()
    /** Lines already taken up by a hotel bill's total, per event, so a second mention does not bring them back. */
    const absorbed = new Map<ImportEvent, Set<string>>()
    const signature = (c: { item: string; amount: number; currency: string | null }) => `${c.item.toLowerCase()}|${c.amount}|${c.currency ?? ''}`
    let dropped = 0

    for (const entry of list as Record<string, any>[]) {
        if (!entry || typeof entry !== 'object') { dropped++; continue }
        const name = str(entry.name, 300) ?? ''
        const nameQuote = str(entry.name_quote)
        const named = name && nameQuote ? locateQuote(nameQuote, documentText) : null
        // The event must be named in the document, in the words quoted for it.
        // (Years are set aside on both sides: "HIMSS 2025 Global Health Conference" names "HIMSS Global Health Conference".)
        // A hotel bill names its hotel, and that is not an event.
        const aHotel = !!name && (Array.isArray(entry.stays) ? entry.stays : []).some((stay: any) => { const hotel = str(stay?.hotel_name, 200); return !!hotel && (has(hotel, name) || has(name, hotel)) })
        const inWords = !!name && !!nameQuote && !!named && !aHotel && has(baseName(nameQuote), baseName(name) || name)
        // Anything else is not named by the document. Its values are checked like any other, and a person says which
        // event they are for: the event the import was opened from, or one chosen on the review page.
        const chosen = !inWords && !!assumedEvent
        const unnamed = !inWords && !chosen
        const eventName = chosen ? assumedEvent! : unnamed ? `Event not named in ${fileName}` : baseName(name) || name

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

        // A document that does not name the event cannot state its dates or its year: an arrival date
        // or an invoice date is not the event's. Those are left for the person who chose the event.
        if (!inWords) dropped += [entry.start_date, entry.end_date].filter(Boolean).length
        const start = inWords ? keepDate(entry.start_date, 'Starts') : null
        let end = inWords ? keepDate(entry.end_date, 'Ends') : null
        if (start && end && end < start) { end = null; dropped++ }

        // The year is taken from what is written: the dates, else the words naming the event.
        const stated = Number.isInteger(entry.year) && entry.year >= 1990 && entry.year <= 2200 ? (entry.year as number) : null
        const inName = inWords && named ? named.quote.match(/\b((?:19|20)\d{2})\b/) : null
        const year = start ? Number(start.slice(0, 4)) : inName ? Number(inName[1]) : inWords && stated !== null && new RegExp(`\\b${stated}\\b`).test(documentText) ? stated : null
        if (stated !== null && year === null) dropped++
        if (year === null) issues.push('No year was found in the file for this event.')
        else if (!start && !inName) issues.push(`The year ${year} is written in the document but not next to the event's name. Check it is the right year.`)
        if (chosen) issues.push(`${fileName} does not name this event. It is filed here because you chose the event.`)
        if (unnamed) issues.push(`${fileName} does not say which event this is for. Choose the event.`)

        let participation: ParticipationType | null = null
        if (entry.participation) {
            const found = located(entry.participation.quote)
            // The words quoted must themselves say it: "Gold sponsor" for sponsor.
            if (found && parseParticipation(found.quote) === entry.participation.value) {
                participation = entry.participation.value as ParticipationType
                evidence.push({ label: `How we took part: ${participation}`, ...found })
            } else if (found) dropped++
        }

        const key = unnamed ? `? ${fileName.replace(/\|/g, ' ')}|` : eventKey(eventName, year)
        let event = events.get(key)
        if (!event) {
            event = {
                key, name: eventName, year, ...(unnamed ? { unnamed: true } : {}), start_date: null, end_date: null, city: null, country: null, participation_type: null, owner: null,
                package_name: null, booth_number: null, costs: [], people: [], stay: null, personStays: {}, peopleSources: {}, evidence: [],
                review: { leads: null, meetings: null, pipeline: null, pipeline_currency: null, rating: null, go_again: null, went_well: null, to_improve: null, summary: null },
                sources: [], issues: [],
            }
            events.set(key, event)
        }
        const ev = event
        ev.sources.push(inWords && named ? at(named.quote, named.page) : { sheet: fileName, row: 0, label: 'the document does not name the event; a person chose it' })
        if (!inWords) loose.add(ev)
        ev.start_date ??= start
        ev.end_date ??= end
        ev.participation_type ??= participation
        for (const issue of issues) if (!ev.issues.includes(issue)) ev.issues.push(issue)

        /** The cost lines of this entry, so that a hotel bill is not counted both line by line and as its total. */
        const lines: { cost: ImportEvent['costs'][number]; page: number | null; shown: Evidence }[] = []
        const repeats = new Map<ImportEvent['costs'][number], number>()
        for (const cost of Array.isArray(entry.costs) ? entry.costs.slice(0, 80) : []) {
            const item = str(cost?.item, 300)
            const amount = typeof cost?.amount === 'number' && Number.isFinite(cost.amount) && cost.amount > 0 && cost.amount < 1e10 ? Math.round(cost.amount * 100) / 100 : null
            const found = located(cost?.quote)
            if (!found) continue
            if (!item || amount === null || !numberInQuote(amount, found.quote) || NOT_SPENT.test(found.quote)) { dropped++; continue }
            const currency = writtenCurrency(cost.currency, found.quote)
            // A line with the same name and amount is imported once: it cannot be told from a repeat, and the
            // record keeps one such line per event. It still counts when a bill's lines are added up below.
            const twin = lines.find((l) => l.cost.item.toLowerCase() === item.toLowerCase() && l.cost.amount === amount && l.cost.currency === currency)
            if (twin) { repeats.set(twin.cost, (repeats.get(twin.cost) ?? 1) + 1); lines.push({ ...twin, page: found.page }); continue }
            if (ev.costs.some((c) => c.item.toLowerCase() === item.toLowerCase() && c.amount === amount && c.currency === currency) || absorbed.get(ev)?.has(signature({ item, amount, currency }))) continue
            const vendor = str(cost.vendor, 300)
            const line = { item, amount, currency, vendor: vendor && has(documentText, vendor) ? vendor : null, source: at(found.quote, found.page) }
            const shown = { label: `Cost: ${item} — ${amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, ...found }
            ev.costs.push(line)
            evidence.push(shown)
            lines.push({ cost: line, page: found.page, shown })
        }
        /**
         * When cost lines from the same part of the document add up exactly to a stay's total, they are
         * that bill's own lines (nights, fees, tax). The total stands for them; they are not added on top.
         */
        const absorbLines = (total: number, page: number | null, hotel: string) => {
            const near = lines.filter((l) => page === null || l.page === null || Math.abs(l.page - page) <= 1).slice(0, 16)
            const want = Math.round(total * 100)
            let parts: typeof lines | null = null
            for (let mask = (1 << near.length) - 1; mask > 0 && !parts; mask--) {
                const subset = near.filter((_, i) => mask & (1 << i))
                if (subset.reduce((sum, l) => sum + Math.round(l.cost.amount * 100), 0) === want) parts = subset
            }
            if (!parts) return
            for (const part of parts) {
                // A line listed several times is here several times, and is one cost.
                if (ev.costs.includes(part.cost)) ev.costs.splice(ev.costs.indexOf(part.cost), 1)
                absorbed.set(ev, (absorbed.get(ev) ?? new Set()).add(signature(part.cost)))
                if (evidence.includes(part.shown)) evidence.splice(evidence.indexOf(part.shown), 1)
                lines.splice(lines.indexOf(part), 1)
                repeats.delete(part.cost)
            }
            const issue = `${parts.length === 1 ? 'One cost line is' : `${parts.length} cost lines add up to`} the ${total.toLocaleString('en-US', { minimumFractionDigits: 2 })} bill from ${hotel}. ${parts.length === 1 ? 'It is' : 'They are'} recorded once, as that stay, not on top of it.`
            if (!ev.issues.includes(issue)) ev.issues.push(issue)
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
            // On a folio the guest is named at the head and the total stated at the foot. Each may have its
            // own words, as long as they stand by the stay's: on its page or the next, not somewhere else.
            const nearby = (quote: unknown) => {
                const q = str(quote)
                const at = q ? locateQuote(q, documentText) : null
                return at && (found.page === null || at.page === null || Math.abs(at.page - found.page) <= 1) ? at : null
            }
            const totalFound = nearby(stay.total_quote)
            const guestFound = nearby(stay.guest_quote)
            const words = [found.quote, guestFound?.quote, totalFound?.quote].filter(Boolean).join('\n')

            const total = typeof stay.total === 'number' && stay.total > 0 && numberInQuote(stay.total, totalFound?.quote ?? found.quote) ? Math.round(stay.total * 100) / 100 : null
            if (typeof stay.total === 'number' && total === null) dropped++
            const date = (v: unknown) => { const d = isoDate(v); if (v && (!d || !dateInQuote(d, words))) { dropped++; return null } return d }
            const checkIn = date(stay.check_in)
            let checkOut = date(stay.check_out)
            if (checkIn && checkOut && checkOut <= checkIn) { checkOut = null; dropped++ }
            const source = at(found.quote, found.page)
            const record: ImportStay = { hotel_name: hotel, check_in: checkIn, check_out: checkOut, total, currency: writtenCurrency(stay.currency, words), source }
            const amount = total !== null ? ` — ${total.toLocaleString('en-US', { minimumFractionDigits: 2 })}` : ''
            const totalAt = totalFound && total !== null ? totalFound : found

            // A stay belongs to one person. With a single guest, named in the words quoted, it is theirs;
            // a shared room cannot be given to either guest.
            const guests = str(stay.guest, 200) ? splitPeople(str(stay.guest, 200)) : []
            const naming = guests.length !== 1 ? null : has(found.quote, guests[0]) ? found : guestFound && has(guestFound.quote, guests[0]) ? guestFound : null
            // "Bo Chen and Cy Diaz shared a room" names Bo Chen, and the room is still not his alone.
            const shared = !!naming && (/\bshar(?:e|ed|es|ing)\b|\broom-?mates?\b|\bdouble occupancy\b/i.test(naming.quote) || ev.people.some((p) => p.toLowerCase() !== guests[0].toLowerCase() && has(naming.quote, p)))
            const namedAt = shared ? null : naming
            if (guests.length === 1 && !namedAt) dropped++
            if (namedAt) {
                const who = addPerson(guests[0], at(namedAt.quote, namedAt.page))
                if (!ev.personStays![who.toLowerCase()]) {
                    if (total !== null) absorbLines(total, totalAt.page, hotel)
                    ev.personStays![who.toLowerCase()] = record
                    evidence.push({ label: `Stay: ${who} at ${hotel}${amount}`, ...namedAt })
                    if (total !== null && totalAt !== namedAt) evidence.push({ label: `Bill total, ${hotel}:${amount.replace(' —', '')}`, ...totalAt })
                    continue
                }
            }
            // Otherwise the bill is recorded as a cost; a hotel with no guest and no amount says nothing to record.
            if (total !== null) {
                absorbLines(total, totalAt.page, hotel)
                ev.costs.push({ item: `Lodging – ${hotel}`, amount: total, currency: record.currency, vendor: hotel, source: at(totalAt.quote, totalAt.page) })
                evidence.push({ label: `Cost: Lodging – ${hotel}${amount}`, ...totalAt })
            } else dropped++
        }

        for (const [cost, times] of repeats) {
            const issue = `“${cost.item}” ${cost.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })} is listed ${times} times in ${fileName}. Identical lines are imported once; if they are separate charges, add the others by hand.`
            if (!ev.issues.includes(issue)) ev.issues.push(issue)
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

    for (const [key, event] of events) {
        // "We declined", about an event nobody can name, is nothing to record either.
        const empty = !event.costs.length && !event.people.length && (event.unnamed || !event.participation_type) && Object.values(event.review).every((v) => v === null)
        if (loose.has(event) && empty && event.sources.every((s) => !s.label?.startsWith('page') && !s.label?.startsWith('"'))) { events.delete(key); dropped++ }
    }
    return { events: [...events.values()], dropped, summary: str(data.summary, 400) }
}

// ------------------------------------------ several documents, one review --

const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2 })

/**
 * Gives an event the year a person chose for it, when the document did not state one. The key
 * changes with it, so that it joins what other documents say about that event and year.
 */
export function withYear(event: ImportEvent, year: number, issue?: string): ImportEvent {
    const issues = event.issues.filter((i) => !i.startsWith('No year'))
    return { ...event, year, key: `${event.key.split('|')[0]}|${year}`, issues: issue ? [...issues, issue] : issues }
}

/**
 * Files an entry under the library's name for its event, once the name the document uses is known
 * to be that event's. "HIMSS 2025" in one document and "HIMSS Global Health Conference" in another
 * are then one entry. The document's own wording stays in the evidence.
 */
export function underLibraryName(event: ImportEvent, libraryName: string): ImportEvent {
    return event.unnamed ? event : { ...event, name: libraryName, key: eventKey(libraryName, event.year) }
}

/**
 * Puts the readings of several documents into one list for review: an invoice, the hotel folios
 * and the post-show report of one event become one entry. Nothing is added up or reconciled. The
 * first document to state a value keeps it, and every disagreement or likely double count is
 * reported to the person importing.
 */
export function mergeDocumentEvents(files: { fileName: string; events: ImportEvent[] }[]): ImportEvent[] {
    const merged = new Map<string, ImportEvent>()
    /** Which document each kept value came from, per event. */
    const origins = new Map<string, Record<string, string>>()

    for (const { fileName, events } of files) {
        for (const event of events) {
            const evidence = (event.evidence ?? []).map((e) => ({ ...e, file: fileName }))
            const current = merged.get(event.key)
            if (!current) {
                merged.set(event.key, {
                    ...event, costs: event.costs.map((c) => ({ ...c })), people: [...event.people], personStays: { ...event.personStays }, peopleSources: { ...event.peopleSources },
                    evidence, review: { ...event.review }, sources: [...event.sources], issues: [...event.issues],
                })
                const from: Record<string, string> = {}
                for (const field of ['start_date', 'end_date', 'participation_type'] as const) if (event[field] !== null) from[field] = fileName
                for (const [field, value] of Object.entries(event.review)) if (value !== null) from[`review.${field}`] = fileName
                origins.set(event.key, from)
                continue
            }
            const from = origins.get(event.key)!
            const note = (issue: string) => { if (!current.issues.includes(issue)) current.issues.push(issue) }
            for (const issue of event.issues) note(issue)
            current.sources.push(...event.sources)
            current.evidence!.push(...evidence)

            for (const [field, label] of [['start_date', 'start date'], ['end_date', 'end date'], ['participation_type', 'way the company took part']] as const) {
                const value = event[field]
                if (value === null) continue
                if (current[field] === null) { (current[field] as string | null) = value; from[field] = fileName }
                else if (current[field] !== value) note(`The documents disagree on the ${label}: ${current[field]} (${from[field]}) and ${value} (${fileName}). The first is used.`)
            }

            for (const cost of event.costs) {
                const sameAmount = current.costs.filter((c) => c.source.sheet !== fileName && Math.round(c.amount * 100) === Math.round(cost.amount * 100))
                // The same line under the same name is one expense, also when only one of the documents writes the currency.
                const same = sameAmount.find((c) => c.item.trim().toLowerCase() === cost.item.trim().toLowerCase() && (c.currency === cost.currency || !c.currency || !cost.currency))
                if (same) {
                    same.currency ??= cost.currency
                    note(`“${cost.item}” ${money(cost.amount)} is in both ${same.source.sheet} and ${fileName}, and is counted once.`)
                    continue
                }
                if (sameAmount.length) note(`${money(cost.amount)} appears in ${sameAmount[0].source.sheet} (“${sameAmount[0].item}”) and in ${fileName} (“${cost.item}”). Both are listed; if they are the same expense, untick one of them.`)
                current.costs.push({ ...cost })
            }

            for (const person of event.people) {
                const key = person.toLowerCase()
                // The spelling first seen is the one kept ("Ana Li", then "ana li").
                const known = current.people.find((p) => p.toLowerCase() === key)
                if (!known) { current.people.push(person); if (event.peopleSources?.[key]) current.peopleSources![key] = event.peopleSources[key] }
                const stay = event.personStays?.[key]
                if (!stay) continue
                const kept = current.personStays![key]
                if (!kept) current.personStays![key] = stay
                else if (kept.hotel_name.toLowerCase() !== stay.hotel_name.toLowerCase() || kept.check_in !== stay.check_in) {
                    note(`${fileName} lists another stay for ${known ?? person}, at ${stay.hotel_name}. Only the first (${kept.hotel_name}, from ${kept.source?.sheet ?? 'another document'}) is imported; add the other by hand.`)
                }
            }

            for (const field of ['leads', 'meetings', 'pipeline', 'went_well', 'to_improve', 'summary'] as const) {
                const value = event.review[field]
                if (value === null) continue
                const label = { leads: 'leads', meetings: 'meetings', pipeline: 'pipeline', went_well: 'what went well', to_improve: 'what to improve', summary: 'the outcome' }[field]
                if (current.review[field] === null) {
                    (current.review[field] as string | number | null) = value
                    from[`review.${field}`] = fileName
                    if (field === 'pipeline') current.review.pipeline_currency = event.review.pipeline_currency
                } else if (current.review[field] !== value) {
                    note(typeof value === 'number'
                        ? `The documents disagree on ${label}: ${current.review[field]} (${from[`review.${field}`]}) and ${value} (${fileName}). The first is used.`
                        : `Both ${from[`review.${field}`]} and ${fileName} have a passage on ${label}. The first is used.`)
                }
            }
        }
    }
    return [...merged.values()]
}
