import test from 'node:test'
import assert from 'node:assert/strict'
import { costTotals, daysUntil, editionDateLabel, editionLocationLabel, editionTiming, formatMoney, safeHttpUrl } from '../src/lib/atlas/types'
import { DEFAULT_FILTERS, filterAtlas, filtersFromParams, filtersToParams, participationBucket } from '../src/lib/atlas/filter'

const today = '2026-12-07'

test('edition dates never claim more precision than is known', () => {
    assert.equal(editionDateLabel({ start_date: '2027-08-03', end_date: '2027-08-05', date_precision: 'exact', year: 2027 }), 'Aug 3–5, 2027')
    assert.equal(editionDateLabel({ start_date: '2024-09-29', end_date: '2024-10-04', date_precision: 'exact', year: 2024 }), 'Sep 29 – Oct 4, 2024')
    assert.equal(editionDateLabel({ start_date: '2026-12-30', end_date: '2027-01-02', date_precision: 'exact', year: 2026 }), 'Dec 30, 2026 – Jan 2, 2027')
    assert.equal(editionDateLabel({ start_date: '2026-11-07', end_date: '2026-11-07', date_precision: 'exact', year: 2026 }), 'Nov 7, 2026')
    assert.equal(editionDateLabel({ start_date: '2027-10-01', end_date: null, date_precision: 'month', year: 2027 }), 'Oct 2027 (exact dates TBC)')
    assert.equal(editionDateLabel({ start_date: null, end_date: null, date_precision: 'tba', year: 2027 }), '2027 · dates TBA')
    // A stored date with "tba" precision is still shown as TBA.
    assert.equal(editionDateLabel({ start_date: '2027-01-01', end_date: null, date_precision: 'tba', year: 2027 }), '2027 · dates TBA')
})

test('timing uses the end date, month precision and explicit status', () => {
    assert.equal(editionTiming({ start_date: '2026-12-05', end_date: '2026-12-08', date_precision: 'exact', status: 'announced' }, today), 'upcoming')
    assert.equal(editionTiming({ start_date: '2026-12-01', end_date: '2026-12-06', date_precision: 'exact', status: 'announced' }, today), 'past')
    assert.equal(editionTiming({ start_date: '2026-12-01', end_date: null, date_precision: 'month', status: 'tba' }, today), 'upcoming')
    assert.equal(editionTiming({ start_date: null, end_date: null, date_precision: 'tba', status: 'tba' }, today), 'undated')
    assert.equal(editionTiming({ start_date: '2027-03-01', end_date: null, date_precision: 'exact', status: 'completed' }, today), 'past')
    assert.equal(daysUntil('2026-12-21', today), 14)
    assert.equal(daysUntil('2026-12-06', today), -1)
    assert.equal(daysUntil('2027-03-09', '2027-03-08'), 1) // across a DST change
})

test('locations and money stay honest', () => {
    assert.equal(editionLocationLabel({ city: null, country: null, attendance_mode: 'online' }), 'Online')
    assert.equal(editionLocationLabel({ city: null, country: null, attendance_mode: null }), 'Location unknown')
    assert.equal(editionLocationLabel({ city: 'Boston', country: 'United States', attendance_mode: 'hybrid' }), 'Boston, United States + online')
    assert.deepEqual(costTotals([{ amount: 16870, currency: 'USD' }, { amount: 566.8, currency: 'USD' }, { amount: 100, currency: 'EUR' }]),
        [{ currency: 'USD', amount: 17436.8 }, { currency: 'EUR', amount: 100 }])
    assert.deepEqual(costTotals([{ amount: 0.1, currency: 'USD' }, { amount: 0.2, currency: 'USD' }]), [{ currency: 'USD', amount: 0.3 }])
    assert.equal(formatMoney(14000, 'USD'), '$14,000')
    assert.equal(formatMoney(644.07, 'USD'), '$644.07')
    assert.equal(safeHttpUrl('javascript:alert(1)'), null)
    assert.equal(safeHttpUrl('not a url'), null)
    assert.equal(safeHttpUrl('https://ai4.io'), 'https://ai4.io/')
})

const row = (over: Record<string, any>) => ({
    name: 'Ai4 2027', year: 2027, start_date: '2027-08-03', end_date: '2027-08-05', date_precision: 'exact' as const, status: 'announced' as const,
    city: 'Las Vegas', country: 'United States', venue: 'The Venetian',
    series: { name: 'Ai4', organizer: 'Ai4 (CloserStill Media)', categories: ['enterprise_ai'] },
    participation: null, missing: [] as string[], ...over,
})

test('atlas filters combine, count per tab and sort by timing', () => {
    const rows = [
        row({ name: 'Ai4 2027' }),
        row({ name: 'Ai4 2026', year: 2026, start_date: '2026-08-04', end_date: '2026-08-06', participation: { participation_type: 'sponsor', stage: 'completed' } }),
        row({ name: 'Ai4 2025', year: 2025, start_date: '2025-08-11', end_date: '2025-08-13', participation: { participation_type: 'sponsor', stage: 'completed' } }),
        row({ name: 'AMIA 2027', city: 'San Diego', start_date: '2027-11-06', end_date: '2027-11-10', series: { name: 'AMIA', organizer: 'American Medical Informatics Association', categories: ['vertical_ai', 'healthcare'] }, participation: { participation_type: 'watching', stage: 'pending' }, missing: ['frequency'] }),
        row({ name: 'NeurIPS 2027', start_date: null, end_date: null, date_precision: 'tba', status: 'tba', city: null, series: { name: 'NeurIPS', organizer: null, categories: ['academic'] } }),
    ]
    const all = filterAtlas(rows, { ...DEFAULT_FILTERS, tab: 'all' }, today)
    assert.deepEqual(all.counts, { upcoming: 2, past: 2, undated: 1, all: 5 })
    assert.deepEqual(all.rows.map((r) => r.name), ['Ai4 2027', 'AMIA 2027', 'NeurIPS 2027', 'Ai4 2026', 'Ai4 2025'])
    assert.deepEqual(filterAtlas(rows, { ...DEFAULT_FILTERS, tab: 'past' }, today).rows.map((r) => r.name), ['Ai4 2026', 'Ai4 2025'])
    assert.deepEqual(filterAtlas(rows, { ...DEFAULT_FILTERS, tab: 'all', participation: 'took_part' }, today).counts.all, 2)
    assert.deepEqual(filterAtlas(rows, { ...DEFAULT_FILTERS, tab: 'all', participation: 'deciding' }, today).rows.map((r) => r.name), ['AMIA 2027'])
    assert.deepEqual(filterAtlas(rows, { ...DEFAULT_FILTERS, tab: 'all', category: 'healthcare' }, today).rows.map((r) => r.name), ['AMIA 2027'])
    assert.deepEqual(filterAtlas(rows, { ...DEFAULT_FILTERS, tab: 'all', needsInfo: true }, today).rows.map((r) => r.name), ['AMIA 2027'])
    assert.deepEqual(filterAtlas(rows, { ...DEFAULT_FILTERS, tab: 'all', q: 'venetian  2026' }, today).rows.map((r) => r.name), ['Ai4 2026'])
    assert.deepEqual(filterAtlas(rows, { ...DEFAULT_FILTERS, tab: 'all', q: 'medical informatics' }, today).rows.map((r) => r.name), ['AMIA 2027'])
    assert.equal(participationBucket(null), 'untracked')
    assert.equal(participationBucket({ participation_type: 'declined', stage: 'completed' }), 'passed')
})

test('filters round-trip through the URL and reject junk', () => {
    const f = { ...DEFAULT_FILTERS, tab: 'past' as const, q: 'ai4', participation: 'took_part' as const, year: '2026', needsInfo: true }
    assert.deepEqual(filtersFromParams(filtersToParams(f)), f)
    assert.equal(filtersToParams(DEFAULT_FILTERS).toString(), '')
    const junk = filtersFromParams(new URLSearchParams('tab=nope&participation=hack&year=20x6&needsInfo=yes'))
    assert.deepEqual(junk, DEFAULT_FILTERS)
})
