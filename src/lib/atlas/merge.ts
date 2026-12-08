import type { Extraction } from './extraction'

/** What a crawl may do to an edition: fill blanks, propose changes for review, add new list items. */
export interface CurrentState {
    edition: Record<string, unknown> & { start_date: string | null; end_date: string | null; date_precision: string; status: string | null }
    audience: Record<string, unknown> | null
    logistics: Record<string, unknown> | null
    packages: { name: string }[]
    deadlines: { deadline_type: string; due_date: string }[]
    tickets: { name: string }[]
    contacts: { name: string; email: string | null }[]
    /** Official hotels already listed (absent = none). */
    hotels?: { name: string }[]
    /** Changes still waiting for review or already dismissed: a crawl never proposes either again. */
    knownChanges: { field_key: string; new_value: unknown }[]
}

export interface MergePlan {
    editionPatch: Record<string, unknown>
    audiencePatch: Record<string, unknown>
    logisticsPatch: Record<string, unknown>
    /** Evidence rows; `current` is true when the value was written, false when it waits in a change. */
    facts: { field_key: string; value: unknown; quote: string; page: number | null; current: boolean }[]
    changes: { field_key: string; old_value: unknown; new_value: unknown; quote: string; page: number | null; severity: 'low' | 'medium' | 'high' }[]
    packages: Extraction['packages']
    deadlines: Extraction['deadlines']
    tickets: Extraction['tickets']
    contacts: Extraction['contacts']
    hotels: Extraction['hotels']
}

const empty = (v: unknown) => v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0)
const norm = (v: unknown) => (typeof v === 'string' ? v.trim().toLowerCase().replace(/\s+/g, ' ') : JSON.stringify(v ?? null))
const sameValue = (a: unknown, b: unknown) => norm(a) === norm(b)

const COUNTRY_ALIASES: Record<string, string> = {
    usa: 'united states', us: 'united states', 'u.s.': 'united states', 'u.s.a.': 'united states', 'united states of america': 'united states',
    uk: 'united kingdom', 'u.k.': 'united kingdom', 'great britain': 'united kingdom', england: 'united kingdom', uae: 'united arab emirates',
}
const PLACE_FIELDS = new Set(['city', 'venue', 'venue_address', 'warehouse_address', 'venue_shipping_address'])
/** "USA" vs "United States", "McCormick Place" vs "McCormick Place Convention Center": the same place, not a change. */
export function samePlace(field: string, a: unknown, b: unknown) {
    if (typeof a !== 'string' || typeof b !== 'string') return sameValue(a, b)
    const clean = (s: string) => norm(s).replace(/[.,®™]/g, '').replace(/\b(the|city|convention center|convention centre|conference center|centre|center)\b/g, '').replace(/\s+/g, ' ').trim()
    if (field === 'country') return (COUNTRY_ALIASES[norm(a)] ?? norm(a)) === (COUNTRY_ALIASES[norm(b)] ?? norm(b))
    if (!PLACE_FIELDS.has(field)) return sameValue(a, b)
    const x = clean(a), y = clean(b)
    return x === y || (x.length >= 4 && y.length >= 4 && (x.includes(y) || y.includes(x)))
}
/** Values a crawl can propose to change; everything else it only fills when blank. */
// Free-text notes are only filled when blank: rewording on a site is not a change worth reviewing.
const REVIEWED: Record<string, 'high' | 'medium' | 'low'> = {
    start_date: 'high', end_date: 'high', city: 'high', country: 'medium', venue: 'high', venue_address: 'medium',
    expected_attendees: 'low', exhibitor_count: 'low', speaker_count: 'low', track_count: 'low',
    warehouse_address: 'medium', venue_shipping_address: 'medium',
}

export function planMerge(current: CurrentState, x: Extraction): MergePlan {
    const plan: MergePlan = { editionPatch: {}, audiencePatch: {}, logisticsPatch: {}, facts: [], changes: [], packages: [], deadlines: [], tickets: [], contacts: [], hotels: [] }
    const pending = new Set(current.knownChanges.map((c) => `${c.field_key}=${norm(c.new_value)}`))

    const consider = (group: 'edition' | 'audience' | 'logistics', patch: Record<string, unknown>, now: Record<string, unknown> | null) => {
        for (const [field, f] of Object.entries(x[group])) {
            const existing = now?.[field]
            const changeKey = group === 'edition' ? field : `${group}.${field}`
            // With only the month known, the stored day is a placeholder: an exact date in that month fills it in.
            const placeholderDate = group === 'edition' && (field === 'start_date' || field === 'end_date') && current.edition.date_precision !== 'exact'
                && (field === 'end_date' || (typeof existing === 'string' && String(f.value).slice(0, 7) === existing.slice(0, 7)) || current.edition.date_precision === 'tba')
            if (empty(existing) || placeholderDate) {
                patch[field] = f.value
                plan.facts.push({ field_key: field, value: f.value, quote: f.quote, page: f.page, current: true })
            } else if (!samePlace(field, existing, f.value) && REVIEWED[field]) {
                if (pending.has(`${changeKey}=${norm(f.value)}`)) continue
                plan.changes.push({ field_key: changeKey, old_value: existing, new_value: f.value, quote: f.quote, page: f.page, severity: REVIEWED[field] })
                plan.facts.push({ field_key: field, value: f.value, quote: f.quote, page: f.page, current: false })
            }
        }
    }
    consider('edition', plan.editionPatch, current.edition)
    consider('audience', plan.audiencePatch, current.audience)
    consider('logistics', plan.logisticsPatch, current.logistics)

    // If the start date needs review, the end date belongs with it: filling the end alone would pair
    // a placeholder start with a real end.
    const startChange = plan.changes.find((c) => c.field_key === 'start_date')
    if (startChange && 'end_date' in plan.editionPatch) {
        const end = x.edition.end_date!
        delete plan.editionPatch.end_date
        plan.facts = plan.facts.filter((f) => !(f.field_key === 'end_date' && f.current))
        if (!sameValue(current.edition.end_date, end.value)) {
            plan.changes.push({ field_key: 'end_date', old_value: current.edition.end_date, new_value: end.value, quote: end.quote, page: end.page, severity: 'high' })
            plan.facts.push({ field_key: 'end_date', value: end.value, quote: end.quote, page: end.page, current: false })
        }
    }

    // Dates move together: filling only one side must still leave start <= end.
    const e = current.edition
    const start = (plan.editionPatch.start_date ?? e.start_date) as string | null
    const end = (plan.editionPatch.end_date ?? e.end_date) as string | null
    if (start && end && end < start) {
        for (const key of ['start_date', 'end_date'] as const) {
            if (key in plan.editionPatch) {
                delete plan.editionPatch[key]
                plan.facts = plan.facts.filter((f) => !(f.field_key === key && f.current))
            }
        }
    }
    if ('start_date' in plan.editionPatch) {
        plan.editionPatch.date_precision = 'exact'
        if (e.status === 'tba' || e.status === null) plan.editionPatch.status = 'announced'
    }

    const known = (list: string[], value: string) => list.includes(value.trim().toLowerCase())
    const packageNames = current.packages.map((p) => p.name.trim().toLowerCase())
    plan.packages = x.packages.filter((p) => !known(packageNames, p.name))
    plan.deadlines = x.deadlines.filter((d) => !current.deadlines.some((c) => c.deadline_type === d.deadline_type && c.due_date === d.due_date))
    const ticketNames = current.tickets.map((t) => t.name.trim().toLowerCase())
    plan.tickets = x.tickets.filter((t) => !known(ticketNames, t.name))
    plan.contacts = x.contacts.filter((c) => !current.contacts.some((k) => k.name.trim().toLowerCase() === c.name.trim().toLowerCase() || (!!c.email && !!k.email && k.email.toLowerCase() === c.email.toLowerCase())))
    const hotelNames = (current.hotels ?? []).map((h) => h.name.trim().toLowerCase())
    const seenHotels = new Set<string>()
    plan.hotels = (x.hotels ?? []).filter((h) => {
        const key = h.name.trim().toLowerCase()
        if (known(hotelNames, h.name) || seenHotels.has(key)) return false
        seenHotels.add(key)
        return true
    })
    return plan
}

/** When to visit the official site again: more often as the event approaches; never after it ends. */
export function nextCrawlAt(edition: { start_date: string | null; end_date: string | null; date_precision: string }, now: Date): Date | null {
    const day = 86_400_000
    const today = now.toISOString().slice(0, 10)
    const end = edition.end_date ?? edition.start_date
    if (edition.date_precision === 'exact' && end && end < today) return null
    if (!edition.start_date || edition.date_precision === 'tba') return new Date(now.getTime() + 14 * day)
    const daysAway = (Date.parse(edition.start_date) - Date.parse(today)) / day
    const gap = daysAway > 180 ? 30 : daysAway > 90 ? 14 : 7
    return new Date(now.getTime() + gap * day)
}
