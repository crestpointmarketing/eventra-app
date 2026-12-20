import { TOOK_PART, editionTiming, type AtlasEdition, type AtlasSeries, type ParticipationStage, type ParticipationType, type PaymentStatus } from '@/lib/atlas/types'
import { formatMinor, nightsBetween } from '@/lib/trips/plan'

// My Events: the company's own history with an event, year by year. The event's
// facts come from the library; everything here is company data.

export type AttendeeRole = 'owner' | 'attendee' | 'booth_staff' | 'speaker'
export type AttendeeStatus = 'planned' | 'attended' | 'cancelled'
export type GoAgain = 'yes' | 'maybe' | 'no'

export const ROLE_LABELS: Record<AttendeeRole, string> = { owner: 'Owner', attendee: 'Attendee', booth_staff: 'Booth staff', speaker: 'Speaker' }
export const ATTENDEE_STATUS_LABELS: Record<AttendeeStatus, string> = { planned: 'Planned', attended: 'Attended', cancelled: 'Did not go' }
export const GO_AGAIN_LABELS: Record<GoAgain, string> = { yes: 'Go again', maybe: 'Maybe', no: 'Do not go again' }

export interface Stay {
    id: string
    attendee_id: string
    hotel_name: string
    edition_hotel_id: string | null
    check_in: string | null
    check_out: string | null
    occupants: number
    nightly_rate_minor: number | null
    total_minor: number | null
    currency: string
    confirmation_number: string | null
    notes: string | null
    is_demo: boolean
}
export interface Attendee {
    id: string
    participation_id: string
    user_id: string | null
    name: string
    role: AttendeeRole
    status: AttendeeStatus
    trip_request_id: string | null
    notes: string | null
    is_demo: boolean
    stays: Stay[]
}
export interface Review {
    id: string
    participation_id: string
    rating: number | null
    go_again: GoAgain | null
    leads_captured: number | null
    meetings_held: number | null
    pipeline_minor: number | null
    currency: string
    went_well: string | null
    to_improve: string | null
    summary: string | null
    is_demo: boolean
}
export interface HistoryCost {
    id: string
    item: string
    amount: number
    currency: string
    vendor: string | null
    contract_status?: string | null
    payment_status: PaymentStatus
    invoice_number?: string | null
    notes?: string | null
    is_demo: boolean
}
export interface HistoryParticipation {
    id: string
    participation_type: ParticipationType
    stage: ParticipationStage
    owner_names: string | null
    package_name: string | null
    booth_number: string | null
    outcome: string | null
    lead_capture_method: string | null
    decision_notes: string | null
    relevance_score: number | null
    event_id: string | null
    updated_at: string
    costs: HistoryCost[]
    attendees: Attendee[]
    review: Review | null
}
export type HistoryEdition = Pick<AtlasEdition, 'id' | 'name' | 'year' | 'start_date' | 'end_date' | 'date_precision' | 'status' | 'city' | 'country' | 'attendance_mode'> & {
    participation: HistoryParticipation | null
}
export type HistorySeries = Pick<AtlasSeries, 'id' | 'name' | 'organizer' | 'categories' | 'description' | 'website_url'> & { editions: HistoryEdition[] }

/** Amounts per currency in minor units. Currencies are never added together. */
export type Money = { currency: string; minor: number }[]

function add(totals: Map<string, number>, currency: string, minor: number) {
    totals.set(currency, (totals.get(currency) ?? 0) + minor)
}
const list = (totals: Map<string, number>): Money => [...totals.entries()].map(([currency, minor]) => ({ currency, minor })).sort((a, b) => a.currency.localeCompare(b.currency))

export function sumMoney(...parts: Money[]): Money {
    const totals = new Map<string, number>()
    for (const part of parts) for (const m of part) add(totals, m.currency, m.minor)
    return list(totals)
}

/** "$14,000 + €1,200", or null when nothing is recorded. */
export function moneyLabel(money: Money) {
    return money.length ? money.map((m) => formatMinor(m.minor, m.currency)).join(' + ') : null
}

/** Nights of one stay, or null when either date is unknown. */
export function stayNights(stay: Pick<Stay, 'check_in' | 'check_out'>) {
    return stay.check_in && stay.check_out ? nightsBetween(stay.check_in, stay.check_out) : null
}

export interface EditionSummary {
    tookPart: boolean
    /** People who went or plan to go; cancelled people are not counted. */
    people: number
    nights: number
    /** Recorded costs (booth, sponsorship, services…). */
    fees: Money
    lodging: Money
    total: Money
    /** Stays with no total recorded. The totals above leave them out: unknown is never 0. */
    unknownAmounts: number
    leads: number | null
    rating: number | null
    goAgain: GoAgain | null
    /** Only when there are leads, one currency and no unknown amount. */
    costPerLead: { currency: string; minor: number } | null
    hasDemo: boolean
}

export function editionSummary(edition: HistoryEdition): EditionSummary {
    const p = edition.participation
    const fees = new Map<string, number>()
    const lodging = new Map<string, number>()
    let nights = 0, unknownAmounts = 0, hasDemo = false
    const going = (p?.attendees ?? []).filter((a) => a.status !== 'cancelled')
    for (const c of p?.costs ?? []) {
        add(fees, c.currency, Math.round(Number(c.amount) * 100))
        hasDemo ||= c.is_demo
    }
    for (const a of p?.attendees ?? []) hasDemo ||= a.is_demo
    for (const a of going) {
        for (const s of a.stays) {
            hasDemo ||= s.is_demo
            nights += stayNights(s) ?? 0
            if (s.total_minor === null) unknownAmounts += 1
            else add(lodging, s.currency, Number(s.total_minor))
        }
    }
    hasDemo ||= !!p?.review?.is_demo
    const total = sumMoney(list(fees), list(lodging))
    const leads = p?.review?.leads_captured ?? null
    const costPerLead = leads && leads > 0 && total.length === 1 && unknownAmounts === 0
        ? { currency: total[0].currency, minor: Math.round(total[0].minor / leads) }
        : null
    return {
        tookPart: !!p && TOOK_PART.includes(p.participation_type),
        people: going.length,
        nights,
        fees: list(fees),
        lodging: list(lodging),
        total,
        unknownAmounts,
        leads,
        rating: p?.review?.rating ?? null,
        goAgain: p?.review?.go_again ?? null,
        costPerLead,
        hasDemo,
    }
}

export interface SeriesSummary {
    /** Years the company took part, newest first. */
    years: number[]
    total: Money
    unknownAmounts: number
    /** People-trips across all years (one person at two editions counts twice). */
    people: number
    averageRating: number | null
    /** The nearest edition that has not happened yet, whether or not we are going. */
    next: HistoryEdition | null
    /** The most recent edition we took part in. */
    latest: HistoryEdition | null
    /** True when the company has any record for this event, including watching or declined. */
    tracked: boolean
    hasDemo: boolean
}

export function seriesSummary(series: HistorySeries, today: string): SeriesSummary {
    const rows = series.editions.map((edition) => ({ edition, summary: editionSummary(edition) }))
    const took = rows.filter((r) => r.summary.tookPart).sort((a, b) => b.edition.year - a.edition.year || (b.edition.start_date ?? '').localeCompare(a.edition.start_date ?? ''))
    const ratings = took.map((r) => r.summary.rating).filter((r): r is number => r !== null)
    const upcoming = series.editions
        .filter((e) => editionTiming(e, today) === 'upcoming')
        .sort((a, b) => (a.start_date ?? '').localeCompare(b.start_date ?? ''))
    return {
        years: [...new Set(took.map((r) => r.edition.year))],
        total: sumMoney(...took.map((r) => r.summary.total)),
        unknownAmounts: took.reduce((n, r) => n + r.summary.unknownAmounts, 0),
        people: took.reduce((n, r) => n + r.summary.people, 0),
        averageRating: ratings.length ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : null,
        next: upcoming[0] ?? null,
        latest: took[0]?.edition ?? null,
        tracked: series.editions.some((e) => e.participation),
        hasDemo: rows.some((r) => r.summary.hasDemo),
    }
}

/** Newest first; editions without dates sort by year. */
export function newestFirst(editions: HistoryEdition[]) {
    return [...editions].sort((a, b) => b.year - a.year || (b.start_date ?? '').localeCompare(a.start_date ?? ''))
}
