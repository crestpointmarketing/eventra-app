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
    pendingChanges: { field_key: string; new_value: unknown }[]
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
}

const empty = (v: unknown) => v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0)
const norm = (v: unknown) => (typeof v === 'string' ? v.trim().toLowerCase().replace(/\s+/g, ' ') : JSON.stringify(v ?? null))
const sameValue = (a: unknown, b: unknown) => norm(a) === norm(b)
/** Values a crawl can propose to change; everything else it only fills when blank. */
// Free-text notes are only filled when blank: rewording on a site is not a change worth reviewing.
const REVIEWED: Record<string, 'high' | 'medium' | 'low'> = {
    start_date: 'high', end_date: 'high', city: 'high', country: 'medium', venue: 'high', venue_address: 'medium',
    expected_attendees: 'low', exhibitor_count: 'low', speaker_count: 'low', track_count: 'low',
    warehouse_address: 'medium', venue_shipping_address: 'medium',
}

export function planMerge(current: CurrentState, x: Extraction): MergePlan {
    const plan: MergePlan = { editionPatch: {}, audiencePatch: {}, logisticsPatch: {}, facts: [], changes: [], packages: [], deadlines: [], tickets: [], contacts: [] }
    const pending = new Set(current.pendingChanges.map((c) => `${c.field_key}=${norm(c.new_value)}`))

    const consider = (group: 'edition' | 'audience' | 'logistics', patch: Record<string, unknown>, now: Record<string, unknown> | null) => {
        for (const [field, f] of Object.entries(x[group])) {
            const existing = now?.[field]
            const changeKey = group === 'edition' ? field : `${group}.${field}`
            if (empty(existing)) {
                patch[field] = f.value
                plan.facts.push({ field_key: field, value: f.value, quote: f.quote, page: f.page, current: true })
            } else if (!sameValue(existing, f.value) && REVIEWED[field]) {
                if (pending.has(`${changeKey}=${norm(f.value)}`)) continue
                plan.changes.push({ field_key: changeKey, old_value: existing, new_value: f.value, quote: f.quote, page: f.page, severity: REVIEWED[field] })
                plan.facts.push({ field_key: field, value: f.value, quote: f.quote, page: f.page, current: false })
            }
        }
    }
    consider('edition', plan.editionPatch, current.edition)
    consider('audience', plan.audiencePatch, current.audience)
    consider('logistics', plan.logisticsPatch, current.logistics)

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
