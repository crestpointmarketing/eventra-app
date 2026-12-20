import test from 'node:test'
import assert from 'node:assert/strict'
import {
    editionSummary,
    moneyLabel,
    newestFirst,
    seriesSummary,
    stayNights,
    sumMoney,
    type Attendee,
    type HistoryEdition,
    type HistoryParticipation,
    type HistorySeries,
    type Stay,
} from '../src/lib/my-events/history'

const stay = (over: Partial<Stay> = {}): Stay => ({
    id: 's', attendee_id: 'a', hotel_name: 'Venetian', edition_hotel_id: null, check_in: '2026-08-10', check_out: '2026-08-13', occupants: 1,
    nightly_rate_minor: 20000, total_minor: 60000, currency: 'USD', confirmation_number: null, notes: null, is_demo: false, ...over,
})
const person = (name: string, over: Partial<Attendee> = {}): Attendee => ({
    id: name, participation_id: 'p', user_id: null, name, role: 'attendee', status: 'attended', trip_request_id: null, notes: null, is_demo: false, stays: [], ...over,
})
const participation = (over: Partial<HistoryParticipation> = {}): HistoryParticipation => ({
    id: 'p', participation_type: 'exhibitor', stage: 'completed', owner_names: 'Owner', package_name: null, booth_number: null, outcome: null,
    lead_capture_method: null, decision_notes: null, relevance_score: null, event_id: null, updated_at: '2026-12-01T00:00:00Z', costs: [], attendees: [], review: null, ...over,
})
const edition = (year: number, p: HistoryParticipation | null, over: Partial<HistoryEdition> = {}): HistoryEdition => ({
    id: `e${year}`, name: `Ai4 ${year}`, year, start_date: `${year}-08-11`, end_date: `${year}-08-13`, date_precision: 'exact', status: 'announced',
    city: 'Las Vegas', country: 'USA', attendance_mode: 'in_person', participation: p, ...over,
})
const review = (over: object = {}) => ({
    id: 'r', participation_id: 'p', rating: 4, go_again: 'yes' as const, leads_captured: 40, meetings_held: 6, pipeline_minor: null, currency: 'USD',
    went_well: null, to_improve: null, summary: null, is_demo: false, ...over,
})
const cost = (amount: number, currency = 'USD', is_demo = false) => ({ id: `c${amount}`, item: 'Booth', amount, currency, vendor: null, payment_status: 'paid' as const, is_demo })

test('stay nights come from calendar dates and are unknown without both', () => {
    assert.equal(stayNights({ check_in: '2026-12-30', check_out: '2027-01-02' }), 3)
    assert.equal(stayNights({ check_in: '2026-03-07', check_out: '2026-03-09' }), 2)
    assert.equal(stayNights({ check_in: '2026-08-10', check_out: null }), null)
})

test('money is summed per currency and never mixed', () => {
    assert.deepEqual(sumMoney([{ currency: 'USD', minor: 100 }], [{ currency: 'EUR', minor: 50 }, { currency: 'USD', minor: 25 }]), [{ currency: 'EUR', minor: 50 }, { currency: 'USD', minor: 125 }])
    assert.equal(moneyLabel([]), null)
    assert.equal(moneyLabel([{ currency: 'USD', minor: 1400000 }]), '$14,000')
})

test('an edition adds fees and lodging, counts people who went, and gives cost per lead', () => {
    const e = edition(2026, participation({
        costs: [cost(14000), cost(1250.5)],
        attendees: [
            person('A', { stays: [stay()] }),
            person('B', { stays: [stay({ total_minor: 45000, check_out: '2026-08-12' })] }),
            person('C', { status: 'cancelled', stays: [stay({ total_minor: 99999 })] }),
        ],
        review: review(),
    }))
    const s = editionSummary(e)
    assert.equal(s.tookPart, true)
    assert.equal(s.people, 2)
    assert.equal(s.nights, 5)
    assert.deepEqual(s.fees, [{ currency: 'USD', minor: 1525050 }])
    assert.deepEqual(s.lodging, [{ currency: 'USD', minor: 105000 }])
    assert.deepEqual(s.total, [{ currency: 'USD', minor: 1630050 }])
    assert.deepEqual(s.costPerLead, { currency: 'USD', minor: 40751 })
    assert.equal(s.hasDemo, false)
})

test('an unknown amount is left out, reported, and stops cost per lead', () => {
    const s = editionSummary(edition(2026, participation({
        costs: [cost(5000)],
        attendees: [person('A', { stays: [stay({ total_minor: null, check_out: null })] })],
        review: review(),
    })))
    assert.deepEqual(s.total, [{ currency: 'USD', minor: 500000 }])
    assert.equal(s.unknownAmounts, 1)
    assert.equal(s.nights, 0)
    assert.equal(s.costPerLead, null)
})

test('cost per lead needs leads and a single currency', () => {
    assert.equal(editionSummary(edition(2026, participation({ costs: [cost(5000)], review: review({ leads_captured: 0 }) }))).costPerLead, null)
    assert.equal(editionSummary(edition(2026, participation({ costs: [cost(5000)], review: null }))).costPerLead, null)
    assert.equal(editionSummary(edition(2026, participation({ costs: [cost(5000), cost(300, 'EUR')], review: review() }))).costPerLead, null)
})

test('watching or declined is tracked but is not taking part; no record is neither', () => {
    assert.equal(editionSummary(edition(2026, participation({ participation_type: 'watching' }))).tookPart, false)
    assert.equal(editionSummary(edition(2026, participation({ participation_type: 'declined' }))).tookPart, false)
    const none = editionSummary(edition(2026, null))
    assert.deepEqual([none.tookPart, none.people, none.total, none.leads], [false, 0, [], null])
})

test('demo rows anywhere mark the edition', () => {
    assert.equal(editionSummary(edition(2026, participation({ costs: [cost(1, 'USD', true)] }))).hasDemo, true)
    assert.equal(editionSummary(edition(2026, participation({ attendees: [person('A', { is_demo: true })] }))).hasDemo, true)
    assert.equal(editionSummary(edition(2026, participation({ review: review({ is_demo: true }) }))).hasDemo, true)
})

test('a series rolls up the years we took part and finds the next edition', () => {
    const series: HistorySeries = {
        id: 's', name: 'Ai4', organizer: 'Ai4', categories: [], description: null, website_url: null,
        editions: [
            edition(2024, participation({ costs: [cost(8000)], attendees: [person('A')], review: review({ rating: 3 }) })),
            edition(2025, participation({ participation_type: 'declined' })),
            edition(2026, participation({ costs: [cost(14000)], attendees: [person('A'), person('B', { stays: [stay({ total_minor: null })] })], review: review({ rating: 4 }) })),
            edition(2027, participation({ participation_type: 'watching', stage: 'pending' })),
            edition(2028, null, { start_date: null, end_date: null, date_precision: 'tba' }),
        ],
    }
    const s = seriesSummary(series, '2026-12-11')
    assert.deepEqual(s.years, [2026, 2024])
    assert.deepEqual(s.total, [{ currency: 'USD', minor: 2200000 }])
    assert.equal(s.unknownAmounts, 1)
    assert.equal(s.people, 3)
    assert.equal(s.averageRating, 3.5)
    assert.equal(s.next?.year, 2027)
    assert.equal(s.latest?.year, 2026)
    assert.equal(s.tracked, true)
    assert.deepEqual(newestFirst(series.editions).map((e) => e.year), [2028, 2027, 2026, 2025, 2024])
})

test('a series the company has no record for is not tracked', () => {
    const s = seriesSummary({ id: 's', name: 'X', organizer: null, categories: [], description: null, website_url: null, editions: [edition(2027, null)] }, '2026-12-11')
    assert.deepEqual([s.tracked, s.years, s.total, s.averageRating, s.latest], [false, [], [], null, null])
    assert.equal(s.next?.year, 2027)
})
