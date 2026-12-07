import { formatDateOnly } from '@/lib/date-only'

export type DatePrecision = 'exact' | 'month' | 'tba'
export type EditionStatus = 'announced' | 'tba' | 'cancelled' | 'completed'
export type AttendanceMode = 'in_person' | 'online' | 'hybrid'
export type SeriesFormat = 'expo' | 'conference' | 'summit' | 'academic' | 'online' | 'hybrid'
export type Frequency = 'annual' | 'biennial' | 'irregular'
export type ParticipationType = 'watching' | 'exhibitor' | 'sponsor' | 'attendee' | 'speaker' | 'declined' | 'withdrawn' | 'not_pursued'
export type ParticipationStage = 'initial' | 'pending' | 'contracted' | 'paid' | 'completed'
export type PaymentStatus = 'unpaid' | 'partial' | 'paid' | 'unknown'

export interface AtlasSeries {
    id: string
    series_key: string | null
    name: string
    aliases: string[]
    organizer: string | null
    website_url: string | null
    frequency: Frequency | null
    format: SeriesFormat | null
    categories: string[]
    description: string | null
    founded_year: number | null
}

export interface AtlasEdition {
    id: string
    series_id: string
    edition_key: string | null
    name: string
    year: number
    start_date: string | null
    end_date: string | null
    date_precision: DatePrecision
    city: string | null
    country: string | null
    venue: string | null
    venue_address: string | null
    attendance_mode: AttendanceMode | null
    status: EditionStatus | null
    accepts_exhibitors: boolean | null
    accepts_sponsors: boolean | null
    edition_url: string | null
    expo_hours: string | null
    timezone: string | null
    legacy_event_id: string | null
    last_crawled_at?: string | null
    next_crawl_at?: string | null
    crawl_error?: string | null
    updated_at: string
}

export interface ParticipationCost {
    id: string
    participation_id: string
    item: string
    amount: number
    currency: string
    vendor: string | null
    contract_status: string | null
    payment_status: PaymentStatus
    invoice_number: string | null
    notes: string | null
}

export interface Participation {
    id: string
    edition_id: string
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
    costs: ParticipationCost[]
}

export const PARTICIPATION_LABELS: Record<ParticipationType, string> = {
    watching: 'Watching',
    exhibitor: 'Exhibitor',
    sponsor: 'Sponsor',
    attendee: 'Attendee',
    speaker: 'Speaker',
    declined: 'Declined',
    withdrawn: 'Withdrawn',
    not_pursued: 'Not pursued',
}
/** Types that mean the company actually took (or is taking) part. */
export const TOOK_PART: ParticipationType[] = ['exhibitor', 'sponsor', 'attendee', 'speaker']
export const STAGE_LABELS: Record<ParticipationStage, string> = {
    initial: 'Initial contact',
    pending: 'Deciding',
    contracted: 'Contracted',
    paid: 'Paid',
    completed: 'Completed',
}
export const PAYMENT_LABELS: Record<PaymentStatus, string> = { unpaid: 'Unpaid', partial: 'Partly paid', paid: 'Paid', unknown: 'Unknown' }
export const STATUS_LABELS: Record<EditionStatus, string> = { announced: 'Announced', tba: 'Dates TBA', cancelled: 'Cancelled', completed: 'Completed' }
export const MODE_LABELS: Record<AttendanceMode, string> = { in_person: 'In person', online: 'Online', hybrid: 'Hybrid' }
export const FORMAT_LABELS: Record<SeriesFormat, string> = { expo: 'Expo', conference: 'Conference', summit: 'Summit', academic: 'Academic conference', online: 'Online event', hybrid: 'Hybrid event' }
export const FREQUENCY_LABELS: Record<Frequency, string> = { annual: 'Annual', biennial: 'Every two years', irregular: 'Irregular' }
export const CATEGORY_LABELS: Record<string, string> = {
    ai_infrastructure: 'AI infrastructure',
    enterprise_ai: 'Enterprise AI',
    vertical_ai: 'Industry AI',
    academic: 'Academic',
    regional: 'Regional',
    healthcare: 'Healthcare',
    pharma: 'Pharma',
    life_sciences: 'Life sciences',
    finance: 'Finance',
    education: 'Education',
}
export function categoryLabel(key: string) {
    return CATEGORY_LABELS[key] ?? key.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())
}

/** Labels for the required fields listed by the atlas_missing_required view. */
export const REQUIRED_FIELD_LABELS: Record<string, string> = {
    organizer: 'Organizer',
    website_url: 'Official website',
    frequency: 'How often it runs',
    format: 'Event format',
    categories: 'Category',
    description: 'Description',
    start_date: 'Start date',
    end_date: 'End date',
    location: 'City and country',
    venue: 'Venue',
    attendance_mode: 'In person or online',
    status: 'Edition status',
    accepts_exhibitors: 'Whether it takes exhibitors',
    accepts_sponsors: 'Whether it takes sponsors',
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Human date for an edition that respects how precisely the date is known. Never invents a day. */
export function editionDateLabel(e: Pick<AtlasEdition, 'start_date' | 'end_date' | 'date_precision' | 'year'>) {
    if (e.date_precision === 'tba' || !e.start_date) return `${e.year} · dates TBA`
    if (e.date_precision === 'month') {
        const month = Number(e.start_date.slice(5, 7))
        return `${MONTHS[month - 1]} ${e.start_date.slice(0, 4)} (exact dates TBC)`
    }
    const start = e.start_date
    const end = e.end_date
    if (!end || end === start) return formatDateOnly(start)
    const [sy, sm, sd] = start.split('-').map(Number)
    const [ey, em, ed] = end.split('-').map(Number)
    if (sy === ey && sm === em) return `${MONTHS[sm - 1]} ${sd}–${ed}, ${sy}`
    if (sy === ey) return `${MONTHS[sm - 1]} ${sd} – ${MONTHS[em - 1]} ${ed}, ${sy}`
    return `${formatDateOnly(start)} – ${formatDateOnly(end)}`
}

export function editionLocationLabel(e: Pick<AtlasEdition, 'city' | 'country' | 'attendance_mode'>) {
    if (e.attendance_mode === 'online') return 'Online'
    const place = [e.city, e.country].filter(Boolean).join(', ')
    if (!place) return 'Location unknown'
    return e.attendance_mode === 'hybrid' ? `${place} + online` : place
}

/** Where an edition sits in time relative to `today` (YYYY-MM-DD). Unknown dates are "undated", never guessed. */
export function editionTiming(e: Pick<AtlasEdition, 'start_date' | 'end_date' | 'date_precision' | 'status'>, today: string): 'upcoming' | 'past' | 'undated' {
    if (e.status === 'completed') return 'past'
    if (!e.start_date || e.date_precision === 'tba') return 'undated'
    if (e.date_precision === 'month') return e.start_date.slice(0, 7) < today.slice(0, 7) ? 'past' : 'upcoming'
    return (e.end_date ?? e.start_date) < today ? 'past' : 'upcoming'
}

/** Whole days from `today` to `date` (both YYYY-MM-DD); negative when the date has passed. */
export function daysUntil(date: string, today: string) {
    const toUtc = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)))
    return Math.round((toUtc(date) - toUtc(today)) / 86_400_000)
}

/** Sum of costs per currency, so mixed currencies are never added together. */
export function costTotals(costs: Pick<ParticipationCost, 'amount' | 'currency'>[]) {
    const totals = new Map<string, number>()
    for (const c of costs) totals.set(c.currency, Math.round(((totals.get(c.currency) ?? 0) + Number(c.amount)) * 100) / 100)
    return [...totals.entries()].map(([currency, amount]) => ({ currency, amount }))
}

export function formatMoney(amount: number, currency: string) {
    try {
        return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: amount % 1 ? 2 : 0 }).format(amount)
    } catch {
        return `${currency} ${amount.toLocaleString('en-US')}`
    }
}

/** Only http(s) links are rendered as links. */
export function safeHttpUrl(value: string | null | undefined) {
    if (!value) return null
    try {
        const url = new URL(value)
        return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null
    } catch {
        return null
    }
}
