import test from 'node:test'
import assert from 'node:assert/strict'
import { markdownCell, sheetToMarkdown, slug } from '../src/lib/export-tables'
import { hasDemo, historyMarkdown, historySheets, withoutDemo } from '../src/lib/my-events/export'
import { libraryMarkdown, librarySheets, type LibraryExportRow } from '../src/lib/atlas/export'
import type { HistorySeries } from '../src/lib/my-events/history'

const series: HistorySeries[] = [{
    id: 's', name: 'Ai4', organizer: 'CloserStill', categories: [], description: null, website_url: null,
    editions: [
        {
            id: 'e26', name: 'Ai4 2026', year: 2026, start_date: '2026-08-11', end_date: '2026-08-13', date_precision: 'exact', status: 'completed', city: 'Las Vegas', country: 'USA', attendance_mode: 'in_person',
            participation: {
                id: 'p', participation_type: 'exhibitor', stage: 'completed', owner_names: 'Dana', package_name: 'Silver', booth_number: '412', outcome: null, lead_capture_method: null, decision_notes: 'Line one\nline two', relevance_score: null, event_id: null, updated_at: '2026-12-01T00:00:00Z',
                costs: [
                    { id: 'c1', item: 'Silver | package', amount: 14000, currency: 'USD', vendor: 'CloserStill', payment_status: 'paid', is_demo: false },
                    { id: 'c2', item: 'Placeholder fee', amount: 4000, currency: 'USD', vendor: null, payment_status: 'unknown', is_demo: true },
                ],
                attendees: [
                    { id: 'a1', participation_id: 'p', user_id: null, name: 'Dana', role: 'owner', status: 'attended', trip_request_id: null, notes: null, is_demo: false, stays: [
                        { id: 's1', attendee_id: 'a1', hotel_name: 'Venetian', edition_hotel_id: null, check_in: '2026-08-10', check_out: '2026-08-14', occupants: 1, nightly_rate_minor: 21400, total_minor: 85600, currency: 'USD', confirmation_number: null, notes: null, is_demo: false },
                        { id: 's2', attendee_id: 'a1', hotel_name: 'Placeholder Hotel', edition_hotel_id: null, check_in: null, check_out: null, occupants: 1, nightly_rate_minor: null, total_minor: null, currency: 'USD', confirmation_number: null, notes: null, is_demo: true },
                    ] },
                    { id: 'a2', participation_id: 'p', user_id: null, name: 'Jordan Placeholder', role: 'booth_staff', status: 'attended', trip_request_id: null, notes: null, is_demo: true, stays: [] },
                ],
                review: { id: 'r', participation_id: 'p', rating: 4, go_again: 'maybe', leads_captured: 46, meetings_held: 9, pipeline_minor: null, currency: 'USD', went_well: 'Steady traffic', to_improve: null, summary: null, is_demo: false },
            },
        },
        { id: 'e27', name: 'Ai4 2027', year: 2027, start_date: null, end_date: null, date_precision: 'tba', status: 'tba', city: null, country: null, attendance_mode: null, participation: null },
    ],
}]

test('markdown cells keep tables intact and leave unknown values empty', () => {
    assert.equal(markdownCell('a | b\nc'), 'a \\| b<br>c')
    assert.equal(markdownCell(null), '')
    assert.equal(markdownCell(0), '0')
    assert.equal(sheetToMarkdown({ name: 'x', columns: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }], rows: [{ a: 1, b: null }] }), '| A | B |\n| --- | --- |\n| 1 |  |')
    assert.equal(slug('Ai4 2026: Las Vegas!'), 'ai4-2026-las-vegas')
    assert.equal(slug('!!!'), 'export')
})

test('history export leaves demo rows out by default and totals only real rows', () => {
    assert.equal(hasDemo(series), true)
    assert.equal(hasDemo(withoutDemo(series)), false)
    const [years, costs, people, stays, reviews] = historySheets(series, { includeDemo: false })
    assert.deepEqual(years.rows.map((r) => [r.year, r.participation, r.people, r.fees, r.lodging, r.total, r.currency, r.unknown, r.leads]), [
        [2027, 'Not tracked', null, null, null, null, null, null, null],
        [2026, 'Exhibitor', 1, 14000, 856, 14856, 'USD', null, 46],
    ])
    assert.equal(years.rows[1].cost_per_lead, 322.96)
    assert.deepEqual(costs.rows.map((r) => r.item), ['Silver | package'])
    assert.deepEqual(people.rows.map((r) => r.name), ['Dana'])
    assert.deepEqual(stays.rows.map((r) => [r.hotel, r.nights, r.total]), [['Venetian', 4, 856]])
    assert.equal(reviews.rows.length, 1)
    assert.equal(years.columns.some((c) => c.key === 'demo'), false)
})

test('history export can include demo rows, marked, and then reports the unknown amount', () => {
    const [years, costs, people, stays] = historySheets(series, { includeDemo: true })
    const y = years.rows.find((r) => r.year === 2026)!
    assert.deepEqual([y.people, y.fees, y.total, y.unknown, y.cost_per_lead, y.demo], [2, 18000, 18856, 1, null, 'yes'])
    assert.deepEqual(costs.rows.map((r) => r.demo), [null, 'yes'])
    assert.deepEqual(people.rows.map((r) => r.demo), [null, 'yes'])
    assert.deepEqual(stays.rows.map((r) => [r.total, r.demo]), [[856, null], [null, 'yes']])
})

test('history markdown is one section per event and year, without demo unless asked', () => {
    const md = historyMarkdown(series, { includeDemo: false }, '2026-12-11')
    assert.match(md, /^# My Events: history by event/)
    assert.match(md, /## Ai4\n/)
    assert.match(md, /### 2026: Exhibitor/)
    assert.match(md, /### 2027: Not tracked/)
    assert.match(md, /\*\*Total recorded:\*\* \$14,856/)
    assert.match(md, /- \*\*Decision notes:\*\* Line one line two/)
    assert.match(md, /\| Silver \\\| package \| CloserStill \| \$14,000 \| Paid \|/)
    assert.match(md, /Venetian: 2026-08-10 to 2026-08-14, 4 nights, \$856/)
    assert.doesNotMatch(md, /placeholder/i)
    const withDemo = historyMarkdown(series, { includeDemo: true }, '2026-12-11')
    assert.match(withDemo, /placeholders, not real records/)
    assert.match(withDemo, /Placeholder Hotel \*\(demo\)\*: dates unknown, amount unknown/)
    assert.match(withDemo, /Jordan Placeholder \*\(demo\)\*: Booth staff, attended/)
})

test('library export holds event facts only and never writes an unknown day', () => {
    const rows: LibraryExportRow[] = [{
        name: 'Ai4 2027', year: 2027, start_date: '2027-08-01', end_date: null, date_precision: 'month', city: 'Las Vegas', country: 'USA', venue: null,
        attendance_mode: 'in_person', status: 'announced', accepts_exhibitors: true, accepts_sponsors: null, edition_url: 'https://ai4.io/',
        series: { name: 'Ai4', organizer: 'CloserStill', categories: ['enterprise_ai'], format: 'conference' }, missing: ['venue', 'end_date'],
    }]
    const [sheet] = librarySheets(rows)
    const r = sheet.rows[0]
    assert.deepEqual([r.start_date, r.end_date, r.dates, r.exhibitors, r.sponsors, r.categories, r.missing], [null, null, 'Aug 2027 (exact dates TBC)', 'Yes', null, 'Enterprise AI', 2])
    assert.equal(sheet.columns.some((c) => /particip|cost|owner/i.test(c.key + c.label)), false)
    assert.match(libraryMarkdown(rows, '2026-12-11'), /\| Ai4 2027 \| CloserStill \| Aug 2027 \(exact dates TBC\) \| Las Vegas \| USA \|  \| In person \| Enterprise AI \| Announced \| https:\/\/ai4\.io\/ \|/)
})
