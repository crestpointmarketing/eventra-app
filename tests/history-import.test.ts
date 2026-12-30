import test from 'node:test'
import assert from 'node:assert/strict'
import {
    cleanColumnMap, defaultTarget, guessColumns, headerRowIndex, matchEvent, parseAmount, parseDate, parseGoAgain, parseParticipation, parseRating,
    planEvent, readEvents, seriesTarget, sheetShape, splitPeople,
    type Cell, type ImportEvent, type LibrarySeries, type PlanOptions, type RawSheet,
} from '../src/lib/my-events/import'
import { parseCsv } from '../src/lib/my-events/import-file'
import { buildDocumentPrompt, mergeDocumentEvents, underLibraryName, verifyDocumentEvents, withYear } from '../src/lib/my-events/import-document'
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
    // Naming one of two people who shared a room does not make it that person's stay.
    const sharedRoom = verifyDocumentEvents({ summary: null, events: [{ ...raw.events[0], costs: [], stays: [{ hotel_name: 'Treasure Island', guest: 'Bo Chen', guest_quote: 'Bo Chen and Cy Diaz shared a room at Treasure Island', check_in: null, check_out: null, total: 1120, total_quote: 'total for the room $1,120.00', currency: null, quote: 'Bo Chen and Cy Diaz shared a room at Treasure Island; total for the room $1,120.00.' }] }] }, REPORT, 'report.pdf').events[0]
    assert.deepEqual([Object.keys(sharedRoom.personStays!), sharedRoom.costs.map((c) => [c.item, c.amount])], [[], [['Lodging – Treasure Island', 1120]]])
    // A declined event the document does not name is nothing to record.
    assert.deepEqual(verifyDocumentEvents({ summary: null, events: [{ ...blank, name: '', name_quote: '', participation: q('declined', 'We will attend RSNA in Chicago next.') }, { ...blank, name: '', name_quote: '', participation: q('attendee', 'We will attend RSNA in Chicago next.') }] }, REPORT, 'report.pdf').events, [])
    assert.deepEqual(rsna.issues, ['No year was found in the file for this event.'])
    // end date, 3 costs, 1 person, the Bellagio stay, meetings, to_improve, RSNA's year, and Dreamforce: its year, its cost, then the entry left with nothing.
    assert.equal(dropped, 12)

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

const FOLIO = `[[page 1]]
The Venetian Resort Las Vegas — guest folio 77-2031
Guest: Ana Li   Arrival March 2, 2025   Departure March 7, 2025
03/02 Room charge   289.00
03/03 Room charge   289.00
Resort fee   $90.00
Tax   61.20
Total charges   USD 729.20
Airport transfer, paid separately   $75.00
Late checkout, estimate $40.00, not yet accepted`

test('a document that names no event is filed under the event the person chose, and nothing else is assumed', () => {
    const blank = { year: null, start_date: null, end_date: null, participation: null, costs: [], people: [], stays: [], leads: null, meetings: null, pipeline: null, went_well: null, to_improve: null, notes: null }
    const chosen = 'HIMSS Global Health Conference & Exhibition (HIMSS)'
    const raw = {
        summary: 'A hotel folio.',
        events: [
            {
                // What a model does with a folio: the arrival as the event's start, a year from the folio number, every line as a cost.
                ...blank, name: chosen, name_quote: 'guest folio 77-2031', year: 2025,
                start_date: { value: '2025-03-02', quote: 'Arrival March 2, 2025' },
                stays: [{ hotel_name: 'The Venetian Resort', guest: 'Ana Li', guest_quote: 'Guest: Ana Li   Arrival March 2, 2025   Departure March 7, 2025', check_in: '2025-03-02', check_out: '2025-03-07', total: 729.2, total_quote: 'Total charges   USD 729.20', currency: 'USD', quote: 'The Venetian Resort Las Vegas — guest folio 77-2031' }],
                costs: [
                    { item: 'Room charge', amount: 289, currency: null, vendor: null, quote: 'Room charge   289.00' },
                    { item: 'Room charge', amount: 289, currency: null, vendor: null, quote: 'Room charge   289.00' },
                    { item: 'Late checkout', amount: 40, currency: null, vendor: null, quote: 'Late checkout, estimate $40.00, not yet accepted' },
                    { item: 'Resort fee', amount: 90, currency: null, vendor: null, quote: 'Resort fee   $90.00' },
                    { item: 'Tax', amount: 61.2, currency: null, vendor: null, quote: 'Tax   61.20' },
                    { item: 'Airport transfer', amount: 75, currency: null, vendor: null, quote: 'Airport transfer, paid separately   $75.00' },
                    { item: 'Parking', amount: 60, currency: null, vendor: null, quote: 'Parking $60.00' },
                ],
            },
            // A second entry under a name the document never uses: its line is one the bill already covers, and it adds nothing.
            { ...blank, name: 'RSNA', name_quote: '', costs: [{ item: 'Resort fee', amount: 90, currency: null, vendor: null, quote: 'Resort fee   $90.00' }] },
            // Nothing the document says at all.
            { ...blank, name: '', name_quote: '', costs: [{ item: 'Gala table', amount: 5000, currency: null, vendor: null, quote: 'Gala table $5,000' }] },
        ],
    }
    // Without a chosen event the folio's content is kept for a person to say which event it is for. It is given no
    // event name, year or dates, and cannot become a new library event.
    const [loose1, ...rest] = verifyDocumentEvents(raw, FOLIO, 'folio.pdf').events
    assert.equal(rest.length, 0)
    assert.deepEqual([loose1.name, loose1.unnamed, loose1.year, loose1.start_date, loose1.key], ['Event not named in folio.pdf', true, null, null, '? folio.pdf|'])
    assert.ok(loose1.issues.includes('folio.pdf does not say which event this is for. Choose the event.'))
    assert.deepEqual(loose1.costs.map((c) => [c.item, c.amount]), [['Airport transfer', 75]])
    assert.equal(loose1.personStays!['ana li'].total, 729.2)
    assert.deepEqual(matchEvent({ name: loose1.name, year: 2025 }, library).confidence, 'none')
    assert.deepEqual(planEvent(withYear(loose1, 2025), { kind: 'new_series' }, 'exhibitor', null, null, options).blockers, ['Choose the library event this document is about.'])
    assert.equal(planEvent(withYear(loose1, 2025), { kind: 'edition', seriesId: 's1', editionId: 'e1' }, 'exhibitor', library[0], null, options).item!.attendees[0].stay!.total_minor, 72920)

    const { events, dropped } = verifyDocumentEvents(raw, FOLIO, 'folio.pdf', chosen)
    assert.equal(events.length, 1)
    const [event] = events
    // The name is the library's. A document that does not name the event cannot give its year or its dates:
    // not the arrival date, not the 2025 written on the folio, not the "2031" in its number.
    assert.deepEqual([event.name, event.year, event.start_date], [chosen, null, null])
    assert.deepEqual(event.issues.slice(0, 2), ['No year was found in the file for this event.', 'folio.pdf does not name this event. It is filed here because you chose the event.'])
    assert.equal(event.sources[0].label, 'the document does not name the event; a person chose it')
    // The stay carries the bill's total, read from the words that state it; the lines that add up to it are not counted again.
    assert.deepEqual({ ...event.personStays!['ana li'], source: undefined }, { hotel_name: 'The Venetian Resort', check_in: '2025-03-02', check_out: '2025-03-07', total: 729.2, currency: 'USD', source: undefined })
    assert.deepEqual(event.costs.map((c) => [c.item, c.amount]), [['Airport transfer', 75]])
    assert.ok(event.issues.includes('4 cost lines add up to the 729.20 bill from The Venetian Resort. They are recorded once, as that stay, not on top of it.'))
    assert.deepEqual(event.evidence!.map((e) => [e.label, e.quote]), [
        ['Cost: Airport transfer — 75.00', 'Airport transfer, paid separately   $75.00'],
        ['Stay: Ana Li at The Venetian Resort — 729.20', 'Guest: Ana Li   Arrival March 2, 2025   Departure March 7, 2025'],
        ['Bill total, The Venetian Resort: 729.20', 'Total charges   USD 729.20'],
    ])
    assert.deepEqual(event.people, ['Ana Li'])
    // The start date, the year, the estimate, the parking line and the gala table.
    assert.equal(dropped, 5)

    // A total quoted from words that are not in the document leaves the stay without an amount, and its lines as they are.
    const loose = verifyDocumentEvents({ summary: null, events: [{ ...raw.events[0], stays: [{ ...raw.events[0].stays[0], total_quote: 'Balance due USD 729.20' }] }] }, FOLIO, 'folio.pdf', chosen).events[0]
    assert.equal(loose.personStays!['ana li'].total, null)
    // Two identical lines are one cost, and the person is told there were two.
    assert.deepEqual(loose.costs.map((c) => c.item), ['Room charge', 'Resort fee', 'Tax', 'Airport transfer'])
    assert.ok(loose.issues.includes('“Room charge” 289.00 is listed 2 times in folio.pdf. Identical lines are imported once; if they are separate charges, add the others by hand.'))
    // A guest the words do not name is nobody's stay: the bill is a lodging cost.
    const unnamed = verifyDocumentEvents({ summary: null, events: [{ ...raw.events[0], stays: [{ ...raw.events[0].stays[0], guest_quote: 'Total charges   USD 729.20' }] }] }, FOLIO, 'folio.pdf', chosen).events[0]
    assert.deepEqual([Object.keys(unnamed.personStays!), unnamed.costs.map((c) => [c.item, c.amount])], [[], [['Airport transfer', 75], ['Lodging – The Venetian Resort', 729.2]]])
    // A bill that names its hotel where an event would be named belongs to the chosen event, or to none.
    const hotelNamed = { summary: null, events: [{ ...raw.events[0], name: 'The Venetian Resort Las Vegas', name_quote: 'The Venetian Resort Las Vegas — guest folio 77-2031' }] }
    assert.deepEqual(verifyDocumentEvents(hotelNamed, FOLIO, 'folio.pdf').events.map((e) => [e.name, e.unnamed, e.start_date]), [['Event not named in folio.pdf', true, null]])
    assert.deepEqual(verifyDocumentEvents(hotelNamed, FOLIO, 'folio.pdf', chosen).events.map((e) => [e.name, e.year]), [[chosen, null]])

    // The person gives the year; the entry then joins what other documents say about that event and year.
    const given = withYear(event, 2025, 'The year 2025 is the one you chose, not one read from the document.')
    assert.deepEqual([given.year, given.key.endsWith('|2025'), given.issues.some((i) => i.startsWith('No year')), given.issues.at(-1)], [2025, true, false, 'The year 2025 is the one you chose, not one read from the document.'])

    // The matching is direct: the edition of that year, a new edition, or a person's choice when the year is unknown.
    assert.deepEqual(seriesTarget(library[0], 2025), { kind: 'edition', seriesId: 's1', editionId: 'e1' })
    assert.deepEqual(seriesTarget(library[0], 2019), { kind: 'new_edition', seriesId: 's1' })
    assert.equal(seriesTarget(library[0], null), null)

    // The model is told about the chosen event only when there is one.
    assert.ok(!buildDocumentPrompt({ fileName: 'a.pdf', text: 'x' })[0].content.includes('The person uploading'))
    assert.ok(buildDocumentPrompt({ fileName: 'a.pdf', text: 'x', assumedEvent: chosen })[0].content.includes(JSON.stringify(chosen)))
})

test('several documents about one event become one entry, with nothing added up and every difference reported', () => {
    const q = (value: unknown, quote: string) => ({ value, quote })
    const blank = { year: null, start_date: null, end_date: null, participation: null, costs: [], people: [], stays: [], leads: null, meetings: null, pipeline: null, went_well: null, to_improve: null, notes: null }
    const INVOICE = `[[page 1]]
Invoice for HIMSS 2025 Global Health Conference
Exhibit space rental (10x20)   USD 18,500.00
Booth electrical   USD 885.00
Ana Li stayed at Wynn Las Vegas, check-in March 2, 2025.
We scanned 98 leads at the booth.`
    const report = verifyDocumentEvents({
        summary: null,
        events: [{
            ...blank, name: 'HIMSS 2025 Global Health Conference', name_quote: 'HIMSS 2025 Global Health Conference, March 3-6, 2025, Las Vegas',
            participation: q('exhibitor', 'We exhibited with a 10x20 booth.'),
            costs: [
                { item: 'Exhibit space rental (10x20)', amount: 18500, currency: null, vendor: null, quote: 'Exhibit space rental (10x20)   $18,500.00   paid to HIMSS' },
                { item: 'Lead retrieval licence', amount: 885, currency: 'USD', vendor: null, quote: 'Lead retrieval licence, 3 devices   USD 885.00' },
            ],
            people: [{ name: 'Ana Li', quote: 'Team on site: Ana Li, Bo Chen and Cy Diaz.' }],
            stays: [{ hotel_name: 'The Venetian Resort', guest: 'Ana Li', check_in: '2025-03-02', check_out: null, total: null, currency: null, quote: 'Ana Li stayed at The Venetian Resort, check-in March 2, 2025, check-out March 7, 2025, folio total $1,645.20.' }],
            leads: q(112, 'We scanned 112 leads at the booth'),
        }],
    }, REPORT, 'report.pdf').events
    const invoice = verifyDocumentEvents({
        summary: null,
        events: [{
            ...blank, name: 'HIMSS 2025 Global Health Conference', name_quote: 'Invoice for HIMSS 2025 Global Health Conference',
            costs: [
                { item: 'Exhibit space rental (10x20)', amount: 18500, currency: 'USD', vendor: null, quote: 'Exhibit space rental (10x20)   USD 18,500.00' },
                { item: 'Booth electrical', amount: 885, currency: 'USD', vendor: null, quote: 'Booth electrical   USD 885.00' },
            ],
            people: [{ name: 'ana li', quote: 'Ana Li stayed at Wynn Las Vegas, check-in March 2, 2025.' }, { name: 'Bo Chen', quote: 'Ana Li stayed at Wynn Las Vegas, check-in March 2, 2025.' }],
            stays: [{ hotel_name: 'Wynn Las Vegas', guest: 'Ana Li', check_in: '2025-03-02', check_out: null, total: null, currency: null, quote: 'Ana Li stayed at Wynn Las Vegas, check-in March 2, 2025.' }],
            leads: q(98, 'We scanned 98 leads at the booth.'),
        }],
    }, INVOICE, 'invoice.pdf').events
    assert.equal(report.length, 1)
    assert.equal(invoice.length, 1)

    const before = JSON.stringify([report, invoice])
    const merged = mergeDocumentEvents([{ fileName: 'report.pdf', events: report }, { fileName: 'invoice.pdf', events: invoice }])
    assert.equal(JSON.stringify([report, invoice]), before, 'the readings themselves are left as they were')
    assert.equal(merged.length, 1)
    const [event] = merged

    // The rental is one line: the same name and amount in both, and the currency is the one a document writes.
    assert.deepEqual(event.costs.map((c) => [c.item, c.amount, c.currency, c.source.sheet]), [
        ['Exhibit space rental (10x20)', 18500, 'USD', 'report.pdf'],
        ['Lead retrieval licence', 885, 'USD', 'report.pdf'],
        ['Booth electrical', 885, 'USD', 'invoice.pdf'],
    ])
    assert.ok(event.issues.includes('“Exhibit space rental (10x20)” 18,500.00 is in both report.pdf and invoice.pdf, and is counted once.'))
    // The same amount under another name may or may not be the same expense: both stay, and the person is told.
    assert.ok(event.issues.includes('885.00 appears in report.pdf (“Lead retrieval licence”) and in invoice.pdf (“Booth electrical”). Both are listed; if they are the same expense, untick one of them.'))
    // One person is one person; the first stay stands and the other is pointed out.
    assert.deepEqual(event.people, ['Ana Li'])
    assert.equal(event.personStays!['ana li'].hotel_name, 'The Venetian Resort')
    assert.ok(event.issues.includes('invoice.pdf lists another stay for Ana Li, at Wynn Las Vegas. Only the first (The Venetian Resort, from report.pdf) is imported; add the other by hand.'))
    // Counts are never added or averaged.
    assert.equal(event.review.leads, 112)
    assert.ok(event.issues.includes('The documents disagree on leads: 112 (report.pdf) and 98 (invoice.pdf). The first is used.'))
    assert.equal(event.participation_type, 'exhibitor')
    assert.deepEqual([...new Set(event.evidence!.map((e) => e.file))], ['report.pdf', 'invoice.pdf'])

    // A line that is the same in both documents, currency included, is counted once.
    const twice = mergeDocumentEvents([{ fileName: 'invoice.pdf', events: invoice }, { fileName: 'copy.pdf', events: invoice }])[0]
    assert.equal(twice.costs.length, 2)
    assert.ok(twice.issues.includes('“Booth electrical” 885.00 is in both invoice.pdf and copy.pdf, and is counted once.'))
    assert.ok(!twice.issues.some((i) => i.includes('another stay') || i.includes('disagree')))

    // Documents that name the event differently are still one entry once both names are known to be the library's event.
    const short = verifyDocumentEvents({ summary: null, events: [{ ...blank, name: 'HIMSS', name_quote: 'Invoice for HIMSS 2025 Global Health Conference', costs: [{ item: 'Booth electrical', amount: 885, currency: 'USD', vendor: null, quote: 'Booth electrical   USD 885.00' }] }] }, INVOICE, 'short.pdf').events
    assert.equal(mergeDocumentEvents([{ fileName: 'report.pdf', events: report }, { fileName: 'short.pdf', events: short }]).length, 2)
    const filed = mergeDocumentEvents([{ fileName: 'report.pdf', events: report }, { fileName: 'short.pdf', events: short }].map((f) => ({ ...f, events: f.events.map((e) => underLibraryName(e, library[0].name)) })))
    assert.deepEqual(filed.map((e) => [e.name, e.year, e.costs.length]), [[library[0].name, 2025, 3]])
    assert.equal(matchEvent(filed[0], library).series?.id, 's1')

    // Each value is cited from its own document.
    const plan = planEvent(event, { kind: 'new_series' }, null, null, null, { ...options, fileName: '2 documents: report.pdf, invoice.pdf' })
    assert.match(plan.item!.costs[1].notes, /^Imported from report\.pdf \(page 2: "Lead retrieval licence/)
    assert.match(plan.item!.costs[2].notes, /^Imported from invoice\.pdf \(page 1: "Booth electrical/)
    assert.equal(plan.duplicateCosts, 0)
    assert.equal(plan.item!.attendees.length, 1)
})
