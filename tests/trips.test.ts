import test from 'node:test'
import assert from 'node:assert/strict'
import {
    addDays, dateWindowIssue, flightSearchUrl, formatMinor, hotelSearchUrl, hotelShare, itemTotals, nearestAirports, nightsBetween,
    passesFromBenefits, policyIssues, suggestTicket, suggestedDates, ticketAccess, ticketRestricted, toMinor, tripDays,
    DEFAULT_POLICY, type TicketOption,
} from '../src/lib/trips/plan'

test('nights and days are calendar arithmetic, across months, years and DST changes', () => {
    assert.equal(nightsBetween('2027-08-01', '2027-08-06'), 5)
    assert.equal(tripDays('2027-08-01', '2027-08-06'), 6)
    assert.equal(nightsBetween('2026-12-30', '2027-01-02'), 3)
    // US DST ends 2027-11-07: still one night.
    assert.equal(nightsBetween('2027-11-06', '2027-11-07'), 1)
    assert.equal(addDays('2027-03-01', -1), '2027-02-28')
    assert.equal(addDays('2028-03-01', -1), '2028-02-29')
    assert.equal(nightsBetween('2027-08-06', '2027-08-01'), 0)
    assert.throws(() => nightsBetween('08/01/2027', '2027-08-06'))
})

test('suggested dates: the day before opening to the day after closing; booth staff from move-in', () => {
    const ai4 = { start_date: '2027-08-02', end_date: '2027-08-05', date_precision: 'exact' }
    assert.deepEqual(suggestedDates(ai4, 'meetings'), { depart: '2027-08-01', return: '2027-08-06' })
    assert.deepEqual(suggestedDates(ai4, 'booth', '2027-07-31', '2027-08-05'), { depart: '2027-07-30', return: '2027-08-06' })
    // Move-in after opening is ignored rather than trusted.
    assert.deepEqual(suggestedDates(ai4, 'booth', '2027-08-03'), { depart: '2027-08-01', return: '2027-08-06' })
    assert.equal(suggestedDates({ start_date: '2027-10-01', end_date: null, date_precision: 'month' }, 'meetings'), null)
    assert.deepEqual(suggestedDates({ start_date: '2027-03-09', end_date: null, date_precision: 'exact' }, 'learning'), { depart: '2027-03-08', return: '2027-03-10' })
})

test('dates far outside the event need a reason; within the allowance they do not', () => {
    const ai4 = { start_date: '2027-08-02', end_date: '2027-08-05', date_precision: 'exact' }
    assert.equal(dateWindowIssue(ai4, '2027-07-31', '2027-08-07', 2), null)
    assert.match(dateWindowIssue(ai4, '2027-07-28', '2027-08-06', 2)!, /arrives 5 days before/)
    assert.match(dateWindowIssue(ai4, '2027-08-01', '2027-08-10', 2)!, /leaves 5 days after/)
    assert.equal(dateWindowIssue({ start_date: null, end_date: null, date_precision: 'tba' }, '2027-01-01', '2027-02-01', 2), null)
})

test('money is entered in dollars, stored in cents, unknown stays unknown', () => {
    assert.equal(toMinor('1,595.50'), 159550)
    assert.equal(toMinor('$159'), 15900)
    assert.equal(toMinor('0.5'), 50)
    assert.equal(toMinor(''), null)
    assert.equal(toMinor('abc'), null)
    assert.equal(toMinor('1.999'), null)
    assert.equal(toMinor(null), null)
    assert.equal(formatMinor(159550), '$1,595.50')
    assert.equal(formatMinor(20000), '$200')
    assert.equal(formatMinor(null), '—')
})

test('shared rooms: each pays their share, and the cap is everyone sharing together', () => {
    assert.equal(hotelShare(30000, 5, 2), 75000)
    assert.equal(hotelShare(25001, 1, 2), 12501)
    const items = [
        { kind: 'hotel' as const, label: 'Venetian (shared)', unit_minor: 30000, occupants: 2, amount_minor: 75000 },
        { kind: 'hotel' as const, label: 'Wynn', unit_minor: 25000, occupants: 1, amount_minor: 125000 },
        { kind: 'meals' as const, label: 'Meals', unit_minor: 5000, occupants: 1, amount_minor: 30000 },
        { kind: 'flight' as const, label: 'DFW-LAS', unit_minor: null, occupants: 1, amount_minor: null },
        { kind: 'other' as const, label: 'Cancelled', unit_minor: null, occupants: 1, amount_minor: 999, booking_status: 'cancelled' as const },
    ]
    const issues = policyIssues(items, DEFAULT_POLICY, 6)
    assert.deepEqual(issues.map((i) => i.kind), ['hotel'])
    assert.match(issues[0].message, /Wynn: \$250 a night is over the \$200 limit/)
    assert.deepEqual(policyIssues(items, DEFAULT_POLICY, 5).map((i) => i.kind), ['hotel', 'meals'])
    const totals = itemTotals(items)
    assert.equal(totals.total, 75000 + 125000 + 30000)
    assert.equal(totals.byKind.hotel, 200000)
    assert.equal(totals.unpriced, 1)
})

const ai4Tickets: TicketOption[] = [
    { id: 'std', name: 'Standard Pass', price: 1595, currency: 'USD', includes: 'Access to keynotes; Track sessions; Exhibit hall', sales_end: null },
    { id: 'vip', name: 'VIP Pass', price: 2795, currency: 'USD', includes: 'All benefits of the Standard Pass', sales_end: null },
    { id: 'startup', name: 'AI Startup Pass', price: null, currency: null, includes: 'Reduced rate; application required', sales_end: null },
    { id: 'gov', name: 'Gov, Academic, & Non-Profit Pass', price: null, currency: null, includes: null, sales_end: null },
]

test('ticket suggestions follow the purpose and skip restricted or expired passes', () => {
    assert.equal(ticketAccess(ai4Tickets[0]), 'full')
    assert.equal(ticketAccess(ai4Tickets[1]), 'premium')
    assert.equal(ticketRestricted(ai4Tickets[2]), true)
    assert.equal(ticketRestricted(ai4Tickets[3]), true)
    assert.equal(ticketRestricted({ name: 'Standard Pass' }), false)
    assert.equal(suggestTicket(ai4Tickets, 'meetings', 0, '2026-12-08').ticketId, 'std')

    const other: TicketOption[] = [
        { id: 'sb', name: 'Super Early Bird Pass', price: 795, currency: 'USD', includes: 'Full access to all conference days', sales_end: '2026-11-30' },
        { id: 'eb', name: 'Early Bird Pass', price: 995, currency: 'USD', includes: 'Full access to all conference days', sales_end: '2027-01-31' },
        { id: 'reg', name: 'Regular Pass', price: 1395, currency: 'USD', includes: 'Full access', sales_end: null },
        { id: 'expo', name: 'Expo Pass', price: 129, currency: 'USD', includes: 'Exhibition', sales_end: null },
        { id: 'student', name: 'Student/Pensioner', price: 505, currency: 'USD', includes: 'Entrance to all Sessions', sales_end: null },
    ]
    assert.equal(suggestTicket(other, 'meetings', 0, '2026-12-08').ticketId, 'eb')
    assert.equal(suggestTicket(other, 'networking', 0, '2026-12-08').ticketId, 'expo')
    assert.equal(suggestTicket(other, 'booth', 0, '2026-12-08').ticketId, 'expo')
    const included = suggestTicket(other, 'booth', 2, '2026-12-08')
    assert.deepEqual([included.ticketId, included.useIncludedPass], [null, true])
    assert.equal(suggestTicket([], 'meetings', 0, '2026-12-08').ticketId, null)
    assert.match(suggestTicket([], 'meetings', 0, '2026-12-08').reason, /No passes are on record/)
})

test('staff passes included with a package are counted from its benefits', () => {
    assert.equal(passesFromBenefits(['10’ x 10’ Booth in Exhibit Hall', 'Two Conference Passes for Staff', 'Bronze Level Placement']), 2)
    assert.equal(passesFromBenefits(['4 full conference passes', '2 expo badges']), 6)
    assert.equal(passesFromBenefits(['Eight Conference Passes for Staff']), 8)
    assert.equal(passesFromBenefits(['Logo on website', '50-word description']), 0)
})

test('airports and search links', () => {
    assert.deepEqual(nearestAirports('Las Vegas'), ['LAS'])
    assert.deepEqual(nearestAirports(' new york city '), ['JFK', 'LGA', 'EWR'])
    assert.deepEqual(nearestAirports('Atlantis'), [])
    const flights = new URL(flightSearchUrl('DFW', 'LAS', '2027-08-01', '2027-08-06'))
    assert.equal(flights.hostname, 'www.google.com')
    assert.equal(flights.searchParams.get('q'), 'Flights from DFW to LAS on 2027-08-01 through 2027-08-06')
    const hotels = new URL(hotelSearchUrl('The Venetian, Las Vegas', '2027-08-01', '2027-08-06', 20000))
    assert.equal(hotels.searchParams.get('checkin'), '2027-08-01')
    assert.equal(hotels.searchParams.get('nflt'), 'price=USD-min-200-1')
    assert.equal(new URL(hotelSearchUrl('X', '2027-08-01', '2027-08-02', null)).searchParams.get('nflt'), null)
})
