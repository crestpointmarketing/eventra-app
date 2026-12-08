/**
 * Trip planning rules shared by the trip pages and tests. Pure functions only:
 * the database recomputes totals and the policy check on submission
 * (submit_trip_request), so these are for showing the traveler what will happen.
 *
 * Money is in minor units (cents). Dates are calendar dates (YYYY-MM-DD) and
 * are compared as calendar days, never through milliseconds.
 */

export type TripPurpose = 'meetings' | 'booth' | 'networking' | 'learning' | 'speaking' | 'other'
export type TripItemKind = 'ticket' | 'flight' | 'hotel' | 'ground' | 'meals' | 'other'
export type TripStatus = 'draft' | 'submitted' | 'approved' | 'rejected' | 'returned' | 'booking' | 'booked' | 'cancelled'
export type BookingStatus = 'planned' | 'booked' | 'paid' | 'cancelled'

export const PURPOSE_LABELS: Record<TripPurpose, string> = {
    meetings: 'Meet customers and partners',
    booth: 'Staff our booth',
    networking: 'Networking',
    learning: 'Attend sessions and learn',
    speaking: 'Speak or present',
    other: 'Other',
}
export const KIND_LABELS: Record<TripItemKind, string> = {
    ticket: 'Event pass', flight: 'Flights', hotel: 'Accommodation', ground: 'Local transportation', meals: 'Meals', other: 'Other',
}
export const STATUS_LABELS: Record<TripStatus, string> = {
    draft: 'Draft', submitted: 'Waiting for approval', approved: 'Approved, to be booked', rejected: 'Rejected',
    returned: 'Returned for changes', booking: 'Booking in progress', booked: 'Booked', cancelled: 'Cancelled',
}
export const BOOKING_LABELS: Record<BookingStatus, string> = { planned: 'Not booked', booked: 'Booked', paid: 'Paid', cancelled: 'Cancelled' }

export interface TravelPolicy { hotel_nightly_cap_minor: number; meal_daily_minor: number; currency: string; flexible_days: number }
export const DEFAULT_POLICY: TravelPolicy = { hotel_nightly_cap_minor: 20000, meal_daily_minor: 5000, currency: 'USD', flexible_days: 2 }

// ----------------------------------------------------------------- dates ---

const DATE = /^\d{4}-\d{2}-\d{2}$/
function dayNumber(date: string) {
    if (!DATE.test(date)) throw new Error(`Not a calendar date: ${date}`)
    const [y, m, d] = date.split('-').map(Number)
    return Date.UTC(y, m - 1, d) / 86_400_000
}
export function addDays(date: string, days: number) {
    return new Date((dayNumber(date) + days) * 86_400_000).toISOString().slice(0, 10)
}
/** Hotel nights between check-in and check-out (calendar days, no time zones involved). */
export function nightsBetween(checkIn: string, checkOut: string) {
    return Math.max(0, dayNumber(checkOut) - dayNumber(checkIn))
}
/** Days away, counting both travel days; meals are budgeted per day. */
export function tripDays(depart: string, ret: string) {
    return Math.max(0, dayNumber(ret) - dayNumber(depart) + 1)
}

export interface EditionDates { start_date: string | null; end_date: string | null; date_precision: string | null }

/**
 * Suggested travel dates: arrive the day before the event opens and fly home the
 * day after it closes. Booth staff arrive on move-in day when it is known.
 */
export function suggestedDates(edition: EditionDates, purpose: TripPurpose, moveIn?: string | null, moveOut?: string | null) {
    if (!edition.start_date || edition.date_precision !== 'exact') return null
    const end = edition.end_date ?? edition.start_date
    const depart = purpose === 'booth' && moveIn && moveIn <= edition.start_date ? addDays(moveIn, -1) : addDays(edition.start_date, -1)
    const ret = purpose === 'booth' && moveOut && moveOut >= end ? addDays(moveOut, 1) : addDays(end, 1)
    return { depart, return: ret }
}

/** Dates more than `flexible_days` outside the event need a reason (the database enforces it too). */
export function dateWindowIssue(edition: EditionDates, depart: string | null, ret: string | null, flexibleDays: number) {
    if (!depart || !ret || !edition.start_date || edition.date_precision !== 'exact') return null
    const end = edition.end_date ?? edition.start_date
    const early = dayNumber(edition.start_date) - dayNumber(depart)
    const late = dayNumber(ret) - dayNumber(end)
    if (early <= flexibleDays && late <= flexibleDays) return null
    const parts = [early > flexibleDays && `arrives ${early} days before the event`, late > flexibleDays && `leaves ${late} days after it ends`].filter(Boolean)
    return `This trip ${parts.join(' and ')}; company policy allows ${flexibleDays}. Add a reason for the dates.`
}

// ----------------------------------------------------------------- money ---

/** "1,595.50" or "1595" → 159550. Empty or invalid → null (unknown, never 0). */
export function toMinor(input: string | number | null | undefined): number | null {
    if (input === null || input === undefined) return null
    const text = String(input).replace(/[$,\s]/g, '')
    if (!/^\d+(\.\d{0,2})?$/.test(text)) return null
    const [whole, frac = ''] = text.split('.')
    return Number(whole) * 100 + Number((frac + '00').slice(0, 2))
}
export function fromMinor(minor: number | null | undefined) {
    if (minor === null || minor === undefined) return ''
    return (minor / 100).toFixed(minor % 100 ? 2 : 0)
}
export function formatMinor(minor: number | null | undefined, currency = 'USD') {
    if (minor === null || minor === undefined) return '—'
    const amount = minor / 100
    try {
        return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: minor % 100 ? 2 : 0 }).format(amount)
    } catch {
        return `${currency} ${amount.toFixed(2)}`
    }
}

/** This traveler's share of a room: nightly room rate × nights ÷ people sharing, rounded to the cent. */
export function hotelShare(nightlyMinor: number, nights: number, occupants: number) {
    return Math.round((nightlyMinor * nights) / Math.max(1, occupants))
}

// ---------------------------------------------------------------- policy ---

export interface PlannedItem { kind: TripItemKind; label: string; unit_minor: number | null; occupants: number; amount_minor: number | null; booking_status?: BookingStatus }

export interface PolicyIssue { kind: 'hotel' | 'meals'; message: string }

/** Same rules as submit_trip_request: room rate within everyone's cap; meals within the daily standard. */
export function policyIssues(items: PlannedItem[], policy: TravelPolicy, days: number): PolicyIssue[] {
    const live = items.filter((i) => i.booking_status !== 'cancelled')
    const issues: PolicyIssue[] = []
    for (const h of live.filter((i) => i.kind === 'hotel' && i.unit_minor !== null)) {
        const cap = policy.hotel_nightly_cap_minor * Math.max(1, h.occupants)
        if ((h.unit_minor ?? 0) > cap) {
            issues.push({ kind: 'hotel', message: `${h.label}: ${formatMinor(h.unit_minor, policy.currency)} a night is over the ${formatMinor(cap, policy.currency)} limit${h.occupants > 1 ? ` for ${h.occupants} people sharing` : ''}.` })
        }
    }
    const meals = live.filter((i) => i.kind === 'meals').reduce((sum, i) => sum + (i.amount_minor ?? 0), 0)
    const mealCap = policy.meal_daily_minor * days
    if (meals > mealCap) {
        issues.push({ kind: 'meals', message: `Meals: ${formatMinor(meals, policy.currency)} is over the ${formatMinor(mealCap, policy.currency)} standard for ${days} day${days === 1 ? '' : 's'}.` })
    }
    return issues
}

export function itemTotals(items: PlannedItem[]) {
    const live = items.filter((i) => i.booking_status !== 'cancelled')
    const byKind = {} as Record<TripItemKind, number>
    for (const i of live) byKind[i.kind] = (byKind[i.kind] ?? 0) + (i.amount_minor ?? 0)
    return { byKind, total: live.reduce((s, i) => s + (i.amount_minor ?? 0), 0), unpriced: live.filter((i) => i.amount_minor === null).length }
}

// --------------------------------------------------------------- tickets ---

export interface TicketOption { id: string; name: string; price: number | null; currency: string | null; includes: string | null; sales_end: string | null }
export type TicketAccess = 'full' | 'expo' | 'premium' | 'unknown'

/** Passes limited to some attendees (students, academics, startups, government…). */
const RESTRICTED = /\b(student|academic|universit|startup|start-up|gov|government|non-?profit|charit|pensioner|retiree|press|media|investor|pharma|biotech|military|member only|members only|speaker|virtual|online|livestream)\b/i
const EXPO = /\b(expo|exhibit(ion)? hall|exhibits? only|explorer|hall pass|networking pass|visitor|floor pass)\b/i
const PREMIUM = /\b(vip|premium|platinum|executive|all[- ]access plus)\b/i
const FULL = /\b(full|all[- ]access|conference|delegate|standard|regular|participant|general admission|summit pass|attendee|in-person|early bird|super early)\b/i

export function ticketAccess(t: Pick<TicketOption, 'name' | 'includes'>): TicketAccess {
    if (PREMIUM.test(t.name)) return 'premium'
    if (EXPO.test(t.name)) return 'expo'
    if (FULL.test(t.name) || /\b(all sessions|full access|all conference|track sessions|keynotes)\b/i.test(t.includes ?? '')) return 'full'
    return 'unknown'
}
export function ticketRestricted(t: Pick<TicketOption, 'name'>) {
    return RESTRICTED.test(t.name)
}

export interface TicketSuggestion { ticketId: string | null; useIncludedPass: boolean; reason: string }

/**
 * Which pass to suggest. Meetings, speaking and learning need sessions and the
 * people there: the cheapest full-access pass. Booth staff use a pass included
 * with the company's booth or sponsorship when there is one, else an expo pass.
 * Networking: an expo or networking pass when the event sells one.
 * Passes limited to students, academics, startups etc. and early-bird prices past
 * their deadline are never suggested. A suggestion is only a suggestion.
 */
export function suggestTicket(tickets: TicketOption[], purpose: TripPurpose, includedPasses: number, today: string): TicketSuggestion {
    if (purpose === 'booth' && includedPasses > 0) {
        return { ticketId: null, useIncludedPass: true, reason: `Your company's package includes ${includedPasses} staff pass${includedPasses === 1 ? '' : 'es'}; use one of those.` }
    }
    const open = tickets.filter((t) => !ticketRestricted(t) && !(t.sales_end && t.sales_end < today))
    const cheapest = (list: TicketOption[]) => [...list].sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity))[0]
    const of = (access: TicketAccess) => open.filter((t) => ticketAccess(t) === access)
    const wantsExpo = purpose === 'booth' || purpose === 'networking'
    const pick = wantsExpo ? cheapest(of('expo')) ?? cheapest(of('full')) : cheapest(of('full')) ?? cheapest(of('premium'))
    if (!pick) {
        return { ticketId: null, useIncludedPass: false, reason: open.length ? 'The passes on record do not say what they include; compare them on the official site.' : 'No passes are on record for this event yet; check the official registration page.' }
    }
    const why = wantsExpo && ticketAccess(pick) === 'expo'
        ? 'gets you into the exhibit hall and networking areas at the lowest price'
        : 'is the lowest-priced pass with full conference access, so you can attend sessions and meet people'
    return { ticketId: pick.id, useIncludedPass: false, reason: `${pick.name} ${why}.` }
}

const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20 }
/** "Two Conference Passes for Staff" → 2. Counts every benefit line that grants passes or badges. */
export function passesFromBenefits(benefits: string[]) {
    let total = 0
    for (const line of benefits) {
        const m = line.match(/\b(\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty)\s+(?:\(\d+\)\s+)?(?:[\w-]+\s+){0,3}(passes|pass|badges|badge|registrations|tickets)\b/i)
        if (m) total += /^\d+$/.test(m[1]) ? Number(m[1]) : NUMBER_WORDS[m[1].toLowerCase()] ?? 0
    }
    return total
}

// ------------------------------------------------------- airports & links ---

const AIRPORTS: Record<string, string[]> = {
    'las vegas': ['LAS'], chicago: ['ORD', 'MDW'], orlando: ['MCO'], 'new york': ['JFK', 'LGA', 'EWR'], 'new york city': ['JFK', 'LGA', 'EWR'],
    boston: ['BOS'], cambridge: ['BOS'], 'san diego': ['SAN'], honolulu: ['HNL'], anaheim: ['SNA', 'LAX'], 'los angeles': ['LAX'],
    philadelphia: ['PHL'], 'college station': ['CLL', 'IAH'], stanford: ['SFO', 'SJC'], 'san francisco': ['SFO'], 'san jose': ['SJC'],
    'santa clara': ['SJC', 'SFO'], 'mountain view': ['SJC', 'SFO'], 'silicon valley': ['SJC', 'SFO'], washington: ['DCA', 'IAD'], mclean: ['IAD', 'DCA'],
    austin: ['AUS'], dallas: ['DFW', 'DAL'], houston: ['IAH', 'HOU'], denver: ['DEN'], seattle: ['SEA'], bellevue: ['SEA'], miami: ['MIA'],
    nashville: ['BNA'], 'new orleans': ['MSY'], pittsburgh: ['PIT'], baltimore: ['BWI'], rochester: ['ROC', 'RST'],
    toronto: ['YYZ'], montreal: ['YUL'], ottawa: ['YOW'], vancouver: ['YVR'], amsterdam: ['AMS'], london: ['LHR', 'LGW'], berlin: ['BER'],
    hamburg: ['HAM'], bremen: ['BRE'], basel: ['BSL'], geneva: ['GVA'], vienna: ['VIE'], milan: ['MXP', 'LIN'], genoa: ['GOA'], cannes: ['NCE'],
    granada: ['GRX'], valencia: ['VLC'], porto: ['OPO'], 'malmö': ['CPH', 'MMX'], dubai: ['DXB'], riyadh: ['RUH'], 'tel aviv': ['TLV'],
    singapore: ['SIN'], seoul: ['ICN'], tokyo: ['HND', 'NRT'], taipei: ['TPE'], johannesburg: ['JNB'], 'rio de janeiro': ['GIG'],
}
/** Airports near the event city, from a built-in table (shown as "check this"). Empty when unknown. */
export function nearestAirports(city: string | null | undefined) {
    return AIRPORTS[(city ?? '').trim().toLowerCase()] ?? []
}

/** Google Flights with the route and dates filled in. Prices are searched there, not stored by Eventra. */
export function flightSearchUrl(from: string, to: string, depart: string, ret: string) {
    const q = `Flights from ${from} to ${to} on ${depart} through ${ret}`
    return `https://www.google.com/travel/flights?q=${encodeURIComponent(q)}`
}

/** Booking.com hotels near a place for the stay, capped at the nightly budget (best effort; the site may ignore the cap). */
export function hotelSearchUrl(place: string, checkIn: string, checkOut: string, maxNightlyMinor: number | null, currency = 'USD') {
    const params = new URLSearchParams({ ss: place, checkin: checkIn, checkout: checkOut, group_adults: '1', no_rooms: '1', selected_currency: currency })
    if (maxNightlyMinor) params.set('nflt', `price=${currency}-min-${Math.floor(maxNightlyMinor / 100)}-1`)
    return `https://www.booking.com/searchresults.html?${params.toString()}`
}
