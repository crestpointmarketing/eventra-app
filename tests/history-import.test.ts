import test from 'node:test'
import assert from 'node:assert/strict'
import {
    cleanColumnMap, defaultTarget, guessColumns, headerRowIndex, matchEvent, parseAmount, parseDate, parseGoAgain, parseParticipation, parseRating,
    planEvent, readEvents, sheetShape, splitPeople,
    type Cell, type ImportEvent, type LibrarySeries, type PlanOptions, type RawSheet,
} from '../src/lib/my-events/import'
import { parseCsv } from '../src/lib/my-events/import-file'
import { verifyDocumentEvents } from '../src/lib/my-events/import-document'
import type { HistoryParticipation } from '../src/lib/my-events/history'

const HEAD = ['Event', 'Year', 'Dates', 'Type', 'Booth fee', 'Travel', 'Total cost', 'Attendees', 'Hotel', 'Leads', 'Go again?', 'Notes']
const tracker: RawSheet = {
    name: 'Events',
    rows: [
        ['OneCo event tracker', null],
        HEAD,
        ['HIMSS 2025', 2025, '2025-03-03', 'Exhibitor', 12000, '$3,400.50', 15400.5, 'Ana Li, Bo Chen', 'Venetian', 85, 'Yes', 'Strong booth traffic'],
        ['Ai4', 2025, 'August 2025', 'Attending', 'TBD', 0, 0, 'Ana Li', 'Aria', 'n/a', 'maybe', null],
        ['Ai4', 2025, null, 'Sponsor', null, 900, 900, 'ana li', null, 12, null, 'Second row'],
        ['Total', null, null, null, 12000, 4300.5, 16300.5, null, null, null, null, null],
    ] as Cell[][],
}
const options: PlanOptions = { currency: 'USD', fileName: 'tracker.xlsx', today: '2026-12-11', useFileType: false }
const library: LibrarySeries[] = [
    { id: 's1', name: 'HIMSS Global Health Conference & Exhibition (HIMSS)', aliases: [], editions: [{ id: 'e1', name: 'HIMSS 2025', year: 2025 }, { id: 'e2', name: 'HIMSS 2026', year: 2026 }] },
    { id: 's2', name: 'Ai4', aliases: ['Ai4 Conference'], editions: [{ id: 'e3', name: 'Ai4 2026', year: 2026 }] },
    { id: 's3', name: 'The AI Summit London', aliases: [], editions: [{ id: 'e4', name: 'The AI Summit London 2025', year: 2025 }] },
    { id: 's4', name: 'The AI Summit New York', aliases: [], editions: [{ id: 'e5', name: 'The AI Summit New York 2025', year: 2025 }] },
]

test('amounts, dates and words are read as written, and anything unclear stays unknown', () => {
    assert.deepEqual(parseAmount('$1,200.50'), { amount: 1200.5, currency: null })
    assert.deepEqual(parseAmount('EUR 3 400'), { amount: 3400, currency: 'EUR' })
    assert.deepEqual(parseAmount('14k'), { amount: 14000, currency: null })
    assert.deepEqual(parseAmount(0), { amount: 0, currency: null })
    for (const unknown of ['TBD', '', 'n/a', '-', 'about 5k', '1.200,50', '(500)', -5, null]) assert.equal(parseAmount(unknown as Cell), null, String(unknown))

    assert.equal(parseDate('2025-03-03'), '2025-03-03')
    assert.equal(parseDate('March 5, 2025'), '2025-03-05')
    assert.equal(parseDate('5 Mar 2025'), '2025-03-05')
    assert.equal(parseDate('Aug 11-13, 2025'), '2025-08-11')
    assert.equal(parseDate('25/03/2025'), '2025-03-25')
    // Could be March 4 or April 3: not decided for the person.
    assert.equal(parseDate('3/4/2025'), null)
    assert.equal(parseDate('August 2025'), null)
    assert.equal(parseDate('2025-02-30'), null)

    assert.equal(parseParticipation('Gold Sponsor'), 'sponsor')
    assert.equal(parseParticipation('Booth 10x10'), 'exhibitor')
    assert.equal(parseParticipation('Did not attend'), 'declined')
    assert.equal(parseParticipation('Confirmed'), null)
    assert.deepEqual(splitPeople('Ana Li, Bo Chen; ana li / Cy Diaz (booth) and Di Wu'), ['Ana Li', 'Bo Chen', 'Cy Diaz', 'Di Wu'])
    assert.deepEqual(splitPeople('3'), [])
    assert.equal(parseRating('4/5'), 4)
    assert.equal(parseRating('8'), null)
    assert.equal(parseGoAgain('Yes - bigger booth'), 'yes')
    assert.equal(parseGoAgain('we will see'), null)
})

test('columns are understood from headings and examples; a total is not counted on top of its parts', () => {
    assert.equal(headerRowIndex(tracker.rows), 1)
    const shape = sheetShape(tracker)
    assert.deepEqual(shape.headers, HEAD)
    assert.equal(shape.dataRows, 4)
    const columns = guessColumns(shape.headers, shape.samples)
    assert.deepEqual(columns, { 0: 'event_name', 1: 'year', 2: 'start_date', 3: 'participation_type', 4: 'cost', 5: 'cost', 7: 'attendees', 8: 'hotel_name', 9: 'leads', 10: 'go_again', 11: 'notes' })
    // A lone total is the cost; "Hotel" holding amounts is the bill; a head-count is not a list of names.
    assert.deepEqual(guessColumns(['Show name', 'Total spend', 'Hotel', 'Attendees'], [['HIMSS'], ['1,200'], ['$900'], ['3']]), { 0: 'event_name', 1: 'cost', 2: 'lodging_total' })
    // What the AI answers is kept only where it is a known meaning, once per meaning.
    assert.deepEqual(cleanColumnMap({ 0: 'event_name', 1: 'event_name', 2: 'cost', 3: 'cost', 4: 'made_up', 9: 'year', x: 'year', 5: 'ignore' }, 6), { 0: 'event_name', 2: 'cost', 3: 'cost' })
})

test('rows become one record per event and year, with disagreements reported instead of merged', () => {
    const shape = sheetShape(tracker)
    const events = readEvents([{ sheet: tracker, columns: guessColumns(shape.headers, shape.samples) }])
    assert.deepEqual(events.map((e) => [e.name, e.year]), [['HIMSS', 2025], ['Ai4', 2025]])
    const [himss, ai4] = events

    assert.equal(himss.start_date, '2025-03-03')
    assert.equal(himss.participation_type, 'exhibitor')
    assert.deepEqual(himss.costs.map((c) => [c.item, c.amount, c.currency]), [['Booth fee', 12000, null], ['Travel', 3400.5, null]])
    assert.deepEqual(himss.people, ['Ana Li', 'Bo Chen'])
    // Two people and one hotel name with no amount: nothing says whose stay it was.
    assert.equal(himss.stay, null)
    assert.ok(himss.issues.some((i) => i.includes('Venetian')))
    assert.deepEqual([himss.review.leads, himss.review.go_again, himss.review.summary], [85, 'yes', 'Strong booth traffic'])
    assert.deepEqual(himss.sources, [{ sheet: 'Events', row: 3 }])

    // "TBD" and 0 add no cost line; "n/a" leads stay unknown; the second row's type is reported, not applied.
    assert.deepEqual(ai4.costs.map((c) => [c.item, c.amount]), [['Travel', 900]])
    assert.equal(ai4.participation_type, 'attendee')
    assert.ok(ai4.issues.some((i) => i.includes('How we took part') && i.includes('sponsor')))
    assert.ok(ai4.issues.some((i) => i.includes('August 2025')))
    assert.equal(ai4.start_date, null)
    assert.deepEqual(ai4.people, ['Ana Li'])
    assert.deepEqual(ai4.stay, { hotel_name: 'Aria', check_in: null, check_out: null, total: null, currency: null })
    assert.equal(ai4.review.leads, 12)
    assert.equal(ai4.review.go_again, 'maybe')
})

test('the year comes from the sheet name or the event name when there is no year column', () => {
    const sheet: RawSheet = { name: '2024 shows', rows: [['Event', 'Cost'], ['HLTH', 500], ["RSNA '23", 700], ['Ai4 2023', 100]] }
    const events = readEvents([{ sheet, columns: { 0: 'event_name', 1: 'cost' } }])
    assert.deepEqual(events.map((e) => [e.name, e.year]), [['HLTH', 2024], ['RSNA', 2024], ['Ai4', 2023]])
    const none = readEvents([{ sheet: { name: 'Sheet1', rows: [['Event'], ['HLTH']] }, columns: { 0: 'event_name' } }])
    assert.equal(none[0].year, null)
    assert.ok(none[0].issues[0].includes('No year'))
})

test('library matching trusts only an exact name or alias', () => {
    const himss = matchEvent({ name: 'HIMSS', year: 2025 }, library)
    assert.deepEqual([himss.confidence, himss.series?.id, himss.edition?.id], ['exact', 's1', 'e1'])
    const alias = matchEvent({ name: 'AI4 Conference', year: 2025 }, library)
    assert.deepEqual([alias.confidence, alias.series?.id, alias.edition], ['exact', 's2', null])
    // Similar wording is offered, never chosen.
    const summit = matchEvent({ name: 'AI Summit', year: 2025 }, library)
    assert.equal(summit.confidence, 'likely')
    assert.equal(summit.series?.id, 's3')
    assert.equal(matchEvent({ name: 'Dreamforce', year: 2025 }, library).confidence, 'none')

    const event = { year: 2025 } as ImportEvent
    assert.deepEqual(defaultTarget(event, himss), { kind: 'edition', seriesId: 's1', editionId: 'e1' })
    assert.deepEqual(defaultTarget(event, alias), { kind: 'new_edition', seriesId: 's2' })
    assert.equal(defaultTarget(event, summit), null)
    assert.equal(defaultTarget({ year: null } as ImportEvent, himss), null)
})

test('a plan adds only what is missing and waits for every decision', () => {
    const shape = sheetShape(tracker)
    const [himss, ai4] = readEvents([{ sheet: tracker, columns: guessColumns(shape.headers, shape.samples) }])
    const existing: HistoryParticipation = {
        id: 'p', participation_type: 'attendee', stage: 'completed', owner_names: 'Owner', package_name: null, booth_number: null, outcome: null, lead_capture_method: null, decision_notes: null, relevance_score: null, event_id: null, updated_at: '2026-12-01T00:00:00Z',
        costs: [{ id: 'c1', item: 'booth fee', amount: 12000, currency: 'USD', vendor: null, payment_status: 'paid', is_demo: false }, { id: 'c2', item: 'Demo', amount: 5, currency: 'USD', vendor: null, payment_status: 'unknown', is_demo: true }],
        attendees: [{ id: 'a1', participation_id: 'p', user_id: null, name: 'ana li', role: 'attendee', status: 'attended', trip_request_id: null, notes: null, is_demo: false, stays: [] }],
        review: { id: 'r', participation_id: 'p', rating: 5, go_again: null, leads_captured: 70, meetings_held: null, pipeline_minor: null, currency: 'USD', went_well: null, to_improve: null, summary: null, is_demo: false },
    }
    const target = { kind: 'edition', seriesId: 's1', editionId: 'e1' } as const

    // No currency chosen: nothing is assumed from the numbers.
    const waiting = planEvent(himss, target, null, library[0], existing, { ...options, currency: null })
    assert.equal(waiting.item, null)
    assert.deepEqual(waiting.blockers, ['Choose the currency of the amounts in this file.'])
    assert.equal(planEvent(himss, null, null, null, null, options).item, null)

    const plan = planEvent(himss, target, null, library[0], existing, options)
    assert.deepEqual([plan.newCosts, plan.duplicateCosts, plan.newPeople, plan.knownPeople, plan.reviewFields, plan.replacesDemo], [1, 1, 1, 1, 2, true])
    assert.deepEqual(plan.typeConflict, { current: 'attendee', file: 'exhibitor' })
    assert.deepEqual(plan.item!.costs, [{ item: 'Travel', amount: 3400.5, currency: 'USD', vendor: null, notes: 'Imported from tracker.xlsx (Events, row 3)' }])
    assert.deepEqual(plan.item!.attendees.map((a) => [a.name, a.status]), [['Bo Chen', 'attended']])
    // The recorded rating and leads stay; only the empty fields are filled.
    assert.deepEqual(plan.item!.review, { rating: null, go_again: 'yes', leads_captured: null, meetings_held: null, pipeline_minor: null, currency: 'USD', went_well: null, to_improve: null, summary: 'Strong booth traffic' })
    assert.deepEqual([plan.item!.set_type, plan.item!.participation_type], [false, null])
    assert.deepEqual(planEvent(himss, target, null, library[0], existing, { ...options, useFileType: true }).item!.participation_type, 'exhibitor')

    // A new year for a known event: the entry is named after the library's event.
    const added = planEvent(ai4, { kind: 'new_edition', seriesId: 's2' }, null, library[1], null, options)
    assert.deepEqual(added.item!.new_edition, { series_id: 's2', series_name: 'Ai4', name: 'Ai4 2025', year: 2025, start_date: null, end_date: null, city: null, country: null })
    assert.deepEqual([added.item!.participation_type, added.item!.stage, added.item!.owner_names], ['attendee', 'completed', 'Ana Li'])
    // One person and one hotel: the stay is theirs, with its amount left unknown.
    assert.deepEqual(added.item!.attendees[0].stay, { hotel_name: 'Aria', check_in: null, check_out: null, total_minor: null, currency: 'USD', notes: 'Imported from tracker.xlsx (Events, row 4)' })

    // How the company took part is asked for, never assumed.
    const untyped = { ...ai4, participation_type: null }
    assert.deepEqual(planEvent(untyped, { kind: 'new_series' }, null, null, null, options).blockers, ['Say how the company took part.'])
    assert.equal(planEvent(untyped, { kind: 'new_series' }, 'watching', null, null, options).item!.owner_names, 'Ana Li')
    assert.equal(planEvent(ai4, { kind: 'skip' }, null, null, null, options).writesNothing, true)
    // Everything already recorded: nothing to do.
    const same = planEvent({ ...himss, costs: [himss.costs[0]], people: ['Ana Li'], review: { ...himss.review, leads: null, go_again: null, summary: null }, participation_type: null }, target, null, library[0], existing, options)
    assert.equal(same.writesNothing, true)
})

test('CSV files keep quoted commas and line breaks inside one cell', () => {
    assert.deepEqual(parseCsv('﻿Event,People,Cost\r\n"HIMSS, Global","Ana Li\nBo Chen","1,200"\r\n,,\r\nAi4,"say ""hi""",5\r\n'),
        [['Event', 'People', 'Cost'], ['HIMSS, Global', 'Ana Li\nBo Chen', '1,200'], ['Ai4', 'say "hi"', '5']])
    assert.deepEqual(parseCsv('Event;Cost\nHLTH;1,5'), [['Event', 'Cost'], ['HLTH', '1,5']])
})

// ------------------------------------------------------------- documents --

const REPORT = `[[page 1]]
Northwind Cloud post-show report
HIMSS 2025 Global Health Conference, March 3-6, 2025, Las Vegas
We exhibited with a 10x20 booth. Team on site: Ana Li, Bo Chen and Cy Diaz.
We scanned 112 leads at the booth and held 14 scheduled meetings. Our 3 demo stations ran all day.
Sales attributes roughly USD 480,000 of new pipeline to the show.
What went well: Booth traffic was strongest on day two.
[[page 2]]
Exhibit space rental (10x20)   $18,500.00   paid to HIMSS
Lead retrieval licence, 3 devices   USD 885.00
Subtotal show services   $19,385.00
Ana Li stayed at The Venetian Resort, check-in March 2, 2025, check-out March 7, 2025, folio total $1,645.20.
Bo Chen and Cy Diaz shared a room at Treasure Island; total for the room $1,120.00.
We will attend RSNA in Chicago next.`

test('a document value is kept only when the words quoted for it are in the document and state it', () => {
    const q = (value: unknown, quote: string) => ({ value, quote })
    const blank = { year: null, start_date: null, end_date: null, participation: null, costs: [], people: [], stays: [], leads: null, meetings: null, pipeline: null, went_well: null, to_improve: null, notes: null }
    const raw = {
        summary: 'A post-show report.',
        events: [
            {
                ...blank, name: 'HIMSS 2025 Global Health Conference', name_quote: 'HIMSS 2025 Global Health Conference, March 3-6, 2025, Las Vegas', year: 2025,
                start_date: q('2025-03-03', 'March 3-6, 2025'), end_date: q('2025-03-09', 'March 3-6, 2025'),
                participation: q('exhibitor', 'We exhibited with a 10x20 booth.'),
                costs: [
                    { item: 'Exhibit space rental (10x20)', amount: 18500, currency: 'USD', vendor: 'HIMSS', quote: 'Exhibit space rental (10x20)   $18,500.00   paid to HIMSS' },
                    { item: 'Lead retrieval licence', amount: 885, currency: 'USD', vendor: 'Cvent', quote: 'Lead retrieval licence, 3 devices   USD 885.00' },
                    // The amount is not the one written; the quote is not in the document; nothing was spent.
                    { item: 'Exhibit space rental', amount: 15800, currency: null, vendor: null, quote: 'Exhibit space rental (10x20)   $18,500.00   paid to HIMSS' },
                    { item: 'Electrical', amount: 900, currency: null, vendor: null, quote: 'Electrical service $900.00' },
                    { item: 'Carpet', amount: 0, currency: null, vendor: null, quote: 'Subtotal show services   $19,385.00' },
                ],
                people: [
                    { name: 'Ana Li', quote: 'Team on site: Ana Li, Bo Chen and Cy Diaz.' }, { name: 'Bo Chen', quote: 'Team on site: Ana Li, Bo Chen and Cy Diaz.' },
                    // Not named in the words quoted.
                    { name: 'Dana Wu', quote: 'Team on site: Ana Li, Bo Chen and Cy Diaz.' },
                ],
                stays: [
                    { hotel_name: 'The Venetian Resort', guest: 'Ana Li', check_in: 'March 2, 2025', check_out: '2025-03-07', total: 1645.2, currency: 'USD', quote: 'Ana Li stayed at The Venetian Resort, check-in March 2, 2025, check-out March 7, 2025, folio total $1,645.20.' },
                    { hotel_name: 'Treasure Island', guest: 'Bo Chen and Cy Diaz', check_in: null, check_out: null, total: 1120, currency: null, quote: 'Bo Chen and Cy Diaz shared a room at Treasure Island; total for the room $1,120.00.' },
                    { hotel_name: 'Bellagio', guest: null, check_in: null, check_out: null, total: 1120, currency: null, quote: 'Bo Chen and Cy Diaz shared a room at Treasure Island; total for the room $1,120.00.' },
                ],
                leads: q(112, 'We scanned 112 leads at the booth'),
                // 3 is written, but about demo stations, not meetings... and "demo" is a meeting word, so the number check alone must not pass a different number.
                meetings: q(41, 'held 14 scheduled meetings'),
                pipeline: { value: 480000, currency: 'USD', quote: 'Sales attributes roughly USD 480,000 of new pipeline to the show.' },
                went_well: 'Booth traffic was strongest on day two.', to_improve: 'Book a corner booth next year.', notes: null,
            },
            // Named in the document, with nothing else stated: listed, with the year left for the person.
            { ...blank, name: 'RSNA', name_quote: 'We will attend RSNA in Chicago next.', year: 2026, participation: q('attendee', 'We will attend RSNA in Chicago next.') },
            // Not in the document at all.
            { ...blank, name: 'Dreamforce 2025', name_quote: 'Dreamforce 2025 in San Francisco', year: 2025, costs: [{ item: 'Pass', amount: 2000, currency: 'USD', vendor: null, quote: 'Dreamforce pass USD 2,000' }] },
        ],
    }
    const { events, dropped, summary } = verifyDocumentEvents(raw, REPORT, 'report.pdf')
    assert.equal(summary, 'A post-show report.')
    assert.deepEqual(events.map((e) => [e.name, e.year]), [['HIMSS Global Health Conference', 2025], ['RSNA', null]])
    const [himss, rsna] = events

    assert.deepEqual([himss.start_date, himss.end_date, himss.participation_type], ['2025-03-03', null, 'exhibitor'])
    // "$" alone never decides the currency; a code written in the quote does. A vendor the document never names is not kept.
    assert.deepEqual(himss.costs.map((c) => [c.item, c.amount, c.currency, c.vendor]), [
        ['Exhibit space rental (10x20)', 18500, null, 'HIMSS'],
        ['Lead retrieval licence', 885, 'USD', null],
        ['Lodging – Treasure Island', 1120, null, 'Treasure Island'],
    ])
    assert.equal(himss.costs[0].source.label, 'page 2: "Exhibit space rental (10x20)   $18,500.00   paid to HIMSS"')
    assert.deepEqual(himss.people, ['Ana Li', 'Bo Chen'])
    // One named guest: the stay is theirs. A shared room is a cost line, not anybody's stay.
    assert.deepEqual(Object.keys(himss.personStays!), ['ana li'])
    assert.deepEqual({ ...himss.personStays!['ana li'], source: undefined }, { hotel_name: 'The Venetian Resort', check_in: '2025-03-02', check_out: '2025-03-07', total: 1645.2, currency: null, source: undefined })
    assert.deepEqual([himss.review.leads, himss.review.meetings, himss.review.pipeline, himss.review.pipeline_currency], [112, null, 480000, 'USD'])
    assert.deepEqual([himss.review.went_well, himss.review.to_improve], ['Booth traffic was strongest on day two.', null])
    assert.ok(himss.evidence!.some((e) => e.label === 'Leads: 112' && e.page === 1))

    assert.equal(rsna.participation_type, 'attendee')
    assert.deepEqual(rsna.issues, ['No year was found in the file for this event.'])
    // end date, 3 costs, 1 person, the Bellagio stay, meetings, to_improve, RSNA's year, the Dreamforce event.
    assert.equal(dropped, 10)

    // The plan gives the stay to its guest and cites the document's words.
    const plan = planEvent(himss, { kind: 'new_series' }, null, null, null, { ...options, fileName: 'report.pdf' })
    assert.equal(plan.stays, 1)
    const ana = plan.item!.attendees.find((a) => a.name === 'Ana Li')!
    assert.deepEqual([ana.stay?.hotel_name, ana.stay?.total_minor, ana.stay?.currency], ['The Venetian Resort', 164520, 'USD'])
    assert.equal(plan.item!.attendees.find((a) => a.name === 'Bo Chen')!.stay, null)
    assert.match(plan.item!.costs[0].notes, /^Imported from report\.pdf \(page 2: "Exhibit space rental/)
    assert.match(ana.notes, /^Imported from report\.pdf \(page 1: "Team on site/)

    assert.deepEqual(verifyDocumentEvents(null, REPORT, 'x.pdf'), { events: [], dropped: 0, summary: null })
})
