import test from 'node:test'
import assert from 'node:assert/strict'
import { costTotals, daysUntil, editionDateLabel, editionLocationLabel, editionTiming, formatMoney, safeHttpUrl } from '../src/lib/atlas/types'
import { EXTRACTION_JSON_SCHEMA, checkDocumentEvent, eventNameVariants, hotelSupported, dateInQuote, deadlineFitsEdition, mentionsOtherEdition, extractionIsEmpty, isAttendeePass, locateQuote, numberInQuote, parseRawExtraction, verifyExtraction } from '../src/lib/atlas/extraction'
import { nextCrawlAt, planMerge, samePlace } from '../src/lib/atlas/merge'
import { pickSitePages } from '../src/lib/atlas/site-pages'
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
    const f = { ...DEFAULT_FILTERS, tab: 'past' as const, q: 'ai4', participation: 'took_part' as const, year: '2026', needsInfo: true, toReview: true }
    assert.deepEqual(filtersFromParams(filtersToParams(f)), f)
    assert.equal(filtersToParams(DEFAULT_FILTERS).toString(), '')
    const junk = filtersFromParams(new URLSearchParams('tab=nope&participation=hack&year=20x6&needsInfo=yes'))
    assert.deepEqual(junk, DEFAULT_FILTERS)
})

const doc = `[[page 1]]
AIDDD Summit 2027 — Exhibitor Prospectus
October 26–28, 2027 · Boston Marriott Copley Place
[[page 2]]
Exhibitor package: $14,000 including booth
and 2 full passes. Contact Amy Butler, amy.butler@kisacoresearch.com
Set-up: Tuesday 26 October, 1–4 PM`

test('quotes must appear in the document; pages are found; line breaks are tolerated', () => {
    assert.deepEqual(locateQuote('October 26-28, 2027', doc), { quote: 'October 26-28, 2027', page: 1 })
    assert.deepEqual(locateQuote('$14,000 including booth and 2 full passes', doc), { quote: '$14,000 including booth and 2 full passes', page: 2 })
    assert.equal(locateQuote('Gold sponsorship $35,000', doc), null)
    assert.equal(locateQuote('ab', doc), null)
    assert.equal(numberInQuote(14000, 'Exhibitor package: $14,000'), true)
    assert.equal(numberInQuote(100, 'Exhibitor package: $1,000'), false)
    assert.equal(numberInQuote(1200000, 'budget of $1.2M'), true)
    assert.equal(numberInQuote(14000, 'Exhibitor package: 14 000 EUR'), true)
    assert.equal(numberInQuote(3000, 'October 26–28, 2027'), false)
})

test('invented values are dropped and counted, real ones kept with their page', () => {
    const { raw, invalid } = parseRawExtraction({
        summary: 'Exhibitor prospectus.',
        edition: { start_date: { value: '2027-10-26', quote: 'October 26–28, 2027' }, venue: { value: 'Hynes Convention Center', quote: 'Hynes Convention Center' } },
        audience: { expected_attendees: { value: 800, quote: 'October 26–28, 2027' } },
        packages: [
            { name: 'Exhibitor package', package_type: 'booth', price: 14000, currency: 'USD', quote: 'Exhibitor package: $14,000 including booth' },
            { name: 'Gold', package_type: 'sponsorship', price: 35000, currency: 'USD', quote: 'Exhibitor package: $14,000 including booth' },
            { name: 'No currency', package_type: 'booth', price: 14000, quote: 'Exhibitor package: $14,000 including booth' },
        ],
        deadlines: [{ deadline_type: 'move_in', due_date: '2027-10-26', quote: 'Set-up: Tuesday 26 October, 1–4 PM' }],
        contacts: [
            { name: 'Amy Butler', role: 'exhibits', email: 'amy.butler@kisacoresearch.com', quote: 'Contact Amy Butler' },
            { name: 'Amy Butler', role: 'exhibits', email: 'amy@invented.example', quote: 'Contact Amy Butler' },
        ],
    })
    assert.equal(invalid, 0)
    const e = verifyExtraction(raw, doc, false, invalid)
    assert.deepEqual(Object.keys(e.edition), ['start_date'])
    const inferred = verifyExtraction(parseRawExtraction({ edition: {
        city: { value: 'Boston', quote: 'Boston Marriott Copley Place' },
        country: { value: 'USA', quote: 'Boston Marriott Copley Place' },
        venue_address: { value: '', quote: '' },
        expo_hours: { value: null, quote: null },
    } }).raw, doc)
    assert.deepEqual(Object.keys(inferred.edition), ['city'])
    assert.equal(inferred.dropped, 1) // only the inferred country; empty fields are simply not stated
    assert.equal(e.edition.start_date.page, 1)
    assert.deepEqual(e.audience, {}) // the number 800 is not in its quote
    assert.deepEqual(e.packages.map((p) => [p.name, p.page]), [['Exhibitor package', 2]])
    assert.equal(e.deadlines.length, 1)
    assert.equal(e.contacts.length, 1)
    assert.equal(e.dropped, 5)
    assert.equal(extractionIsEmpty(e), false)
    assert.equal(extractionIsEmpty(verifyExtraction(parseRawExtraction({}).raw, doc)), true)
})

test('malformed proposals are dropped one by one, never the whole document', () => {
    const { raw, invalid } = parseRawExtraction({
        summary: 'x',
        edition: { start_date: { value: 'Oct 26', quote: 'October 26' }, venue: { value: 'Hynes', quote: 'Hynes' }, city: null },
        audience: { job_levels: { value: [{ label: 'C-level', percent: 25 }], quote: '25% C-level' }, expected_attendees: { value: '2,500', quote: 'abc' } },
        packages: [
            { name: 'x', package_type: 'booth', price: -5, currency: 'USD', quote: 'abc' },
            { name: 'Gold', package_type: 'sponsorship', price: 25000, currency: 'usd', benefits: [], quote: 'Gold Sponsor - $25,000' },
        ],
        contacts: [{ name: 'Jane', role: 'sales', email: 'not-an-email', quote: 'Jane Doe' }],
        deadlines: 'not a list',
    })
    assert.deepEqual(Object.keys(raw.edition), ['venue'])
    assert.deepEqual(raw.audience.job_levels?.value, { 'C-level': 25 })
    assert.deepEqual(raw.packages.map((p) => [p.name, p.currency]), [['Gold', 'USD']])
    assert.equal(raw.contacts.length, 0)
    assert.equal(raw.deadlines.length, 0)
    assert.equal(invalid, 4) // bad date, bad attendee count, negative price, bad email
})

test('the structured-output schema is strict all the way down', () => {
    const walk = (node: any, path: string) => {
        if (!node || typeof node !== 'object') return
        if (node.properties) {
            assert.equal(node.additionalProperties, false, path)
            assert.deepEqual([...node.required].sort(), Object.keys(node.properties).sort(), path)
            for (const [k, v] of Object.entries(node.properties)) walk(v, `${path}.${k}`)
        }
        if (node.items) walk(node.items, `${path}[]`)
    }
    walk(EXTRACTION_JSON_SCHEMA, 'root')
})

const located = (value: unknown, quote = 'q') => ({ value, quote, page: 1 })
const emptyExtraction = { summary: null, edition: {}, audience: {}, logistics: {}, packages: [], deadlines: [], tickets: [], contacts: [], hotels: [], dropped: 0, truncated: false }
const state = (over: Record<string, any> = {}) => ({
    edition: { start_date: null, end_date: null, date_precision: 'tba', status: 'tba', city: 'Boston', venue: null, ...over.edition },
    audience: null, logistics: null, packages: [{ name: 'Gold' }], deadlines: [{ deadline_type: 'cfp', due_date: '2027-03-01' }], tickets: [],
    contacts: [{ name: 'Amy Butler', email: null }], knownChanges: [] as { field_key: string; new_value: unknown }[],
    ...Object.fromEntries(Object.entries(over).filter(([k]) => k !== 'edition')),
})

test('a crawl fills blanks, proposes changes for review and adds only new items', () => {
    const plan = planMerge(state(), {
        ...emptyExtraction,
        edition: { start_date: located('2027-10-26'), end_date: located('2027-10-28'), city: located('Cambridge'), venue: located('Hynes') },
        audience: { expected_attendees: located(800) },
        packages: [{ name: 'gold ', package_type: 'sponsorship', benefits: [], ...located(null) }, { name: 'Silver', package_type: 'sponsorship', benefits: [], ...located(null) }] as any,
        deadlines: [{ deadline_type: 'cfp', due_date: '2027-03-01', ...located(null) }, { deadline_type: 'move_in', due_date: '2027-10-25', ...located(null) }] as any,
        contacts: [{ name: 'amy butler', role: 'exhibits', ...located(null) }, { name: 'Tom', role: 'sales', ...located(null) }] as any,
    })
    assert.deepEqual(plan.editionPatch, { start_date: '2027-10-26', end_date: '2027-10-28', venue: 'Hynes', date_precision: 'exact', status: 'announced' })
    assert.deepEqual(plan.changes.map((c) => [c.field_key, c.old_value, c.new_value, c.severity]), [['city', 'Boston', 'Cambridge', 'high']])
    assert.deepEqual(plan.audiencePatch, { expected_attendees: 800 })
    assert.deepEqual(plan.packages.map((p) => p.name), ['Silver'])
    assert.deepEqual(plan.deadlines.map((d) => d.deadline_type), ['move_in'])
    assert.deepEqual(plan.contacts.map((c) => c.name), ['Tom'])
    assert.equal(plan.facts.filter((f) => !f.current).length, 1)
})

test('a crawl never writes an end date before the start, and never repeats a pending or dismissed change', () => {
    const plan = planMerge(state({ edition: { start_date: '2027-11-06', end_date: null, date_precision: 'exact', status: 'announced', city: 'Boston' }, knownChanges: [{ field_key: 'city', new_value: 'Cambridge' }] }), {
        ...emptyExtraction,
        edition: { end_date: located('2027-11-01'), city: located('Cambridge') },
    })
    assert.deepEqual(plan.editionPatch, {})
    assert.deepEqual(plan.changes, [])
    assert.equal(plan.facts.length, 0)
    const same = planMerge(state(), { ...emptyExtraction, edition: { city: located('  boston ') } })
    assert.deepEqual([same.editionPatch, same.changes], [{}, []])
})

test('crawls come more often as an event approaches and stop after it ends', () => {
    const now = new Date('2026-12-07T12:00:00Z')
    const days = (d: Date | null) => d && Math.round((d.getTime() - now.getTime()) / 86_400_000)
    assert.equal(days(nextCrawlAt({ start_date: '2027-08-03', end_date: '2027-08-05', date_precision: 'exact' }, now)), 30)
    assert.equal(days(nextCrawlAt({ start_date: '2027-04-05', end_date: null, date_precision: 'exact' }, now)), 14)
    assert.equal(days(nextCrawlAt({ start_date: '2027-01-20', end_date: null, date_precision: 'exact' }, now)), 7)
    assert.equal(days(nextCrawlAt({ start_date: null, end_date: null, date_precision: 'tba' }, now)), 14)
    assert.equal(nextCrawlAt({ start_date: '2026-11-07', end_date: '2026-11-11', date_precision: 'exact' }, now), null)
})

test('site pages: same site only, one per kind, no files or the home page itself', () => {
    const html = [
        '<a href="/">Home</a><a href="https://ai4.io/">Home again</a>',
        '<a href="/sponsor">Become a sponsor</a><a href="/exhibit">Exhibit</a>',
        '<a href="/agenda">Agenda</a><a href="https://other.com/tickets">Tickets elsewhere</a>',
        '<a href="/files/prospectus.pdf">Prospectus PDF</a><a href="/pass-options">Get your pass</a>',
        '<a href="mailto:x@ai4.io">Email</a><a href="/privacy">Privacy</a><a href="/travel#hotel">Hotel &amp; travel</a>',
    ].join('\n')
    assert.deepEqual(pickSitePages(html, 'https://ai4.io/'), [
        { url: 'https://ai4.io/sponsor', kind: 'sponsor' },
        { url: 'https://ai4.io/pass-options', kind: 'register' },
        { url: 'https://ai4.io/travel', kind: 'hotel' },
        { url: 'https://ai4.io/agenda', kind: 'agenda' },
    ])
    assert.deepEqual(pickSitePages(html, 'not a url'), [])
})

test('a date must be written in its quote', () => {
    assert.equal(dateInQuote('2027-08-02', 'August 2-5, 2027'), true)
    assert.equal(dateInQuote('2027-08-05', 'August 2-5, 2027'), true)
    assert.equal(dateInQuote('2027-08-01', 'Arrive by the afternoon of Sunday, August 1st'), true)
    assert.equal(dateInQuote('2027-10-26', 'Set-up: Tuesday 26 October, 1–4 PM'), true)
    assert.equal(dateInQuote('2027-10-26', 'Set-up: Tue 26 Oct.'), true)
    assert.equal(dateInQuote('2027-08-02', 'Deadline 8/2/2027'), true)
    assert.equal(dateInQuote('2027-08-02', 'Deadline 2027-08-02'), true)
    assert.equal(dateInQuote('2027-07-01', 'Block closes [INSERT 2027 DATE] or when sold out'), false)
    assert.equal(dateInQuote('2027-08-02', 'August 12-15, 2027'), false)
    assert.equal(dateInQuote('2027-05-03', 'Mayor’s reception on the 3rd'), false)
    assert.equal(dateInQuote('2027-03-09', 'March 9-10, 2027'), true)
})

test('attendee passes found among packages are moved to tickets', () => {
    assert.equal(isAttendeePass('Standard Pass'), true)
    assert.equal(isAttendeePass('Gov, Academic, & Non-Profit Pass'), true)
    assert.equal(isAttendeePass('Exhibitor pass add-on'), false)
    assert.equal(isAttendeePass('Gold Sponsor'), false)
    assert.equal(isAttendeePass('Compass Partner'), false)
    const text = '[[page 1]]\nStandard Pass $1,595 $3,395\nGold Sponsor - $25,000'
    const { raw } = parseRawExtraction({
        packages: [
            { name: 'Standard Pass', package_type: 'other', price: 1595, currency: 'USD', benefits: [], quote: 'Standard Pass $1,595' },
            { name: 'Gold Sponsor', package_type: 'sponsorship', price: 25000, currency: 'USD', benefits: [], quote: 'Gold Sponsor - $25,000' },
        ],
    })
    const e = verifyExtraction(raw, text)
    assert.deepEqual(e.packages.map((p) => p.name), ['Gold Sponsor'])
    assert.deepEqual(e.tickets.map((t) => [t.name, t.price]), [['Standard Pass', 1595]])
})

test('counts need words naming what they count; shares need stated percentages; hours need a time', () => {
    const page = '[[page 1]]\n50 + LEADING EXPERTS\n8 + NETWORKING EVENTS\n150+ Exhibitors\nWho should attend: C-Suite, Investors\nExhibition Hours\nExpo Hall opens 10:30 AM on Days 2 and 3\nMarch 18-19, 2027'
    const { raw } = parseRawExtraction({
        edition: { expo_hours: { value: 'March 18-19, 2027', quote: 'March 18-19, 2027' } },
        audience: {
            exhibitor_count: { value: 50, quote: '50 + LEADING EXPERTS' },
            track_count: { value: 8, quote: '8 + NETWORKING EVENTS' },
            speaker_count: { value: 150, quote: '150+ Exhibitors' },
            job_levels: { value: [{ label: 'C-Suite', percent: 0 }, { label: 'Investors', percent: 0 }], quote: 'Who should attend: C-Suite, Investors' },
        },
    })
    assert.equal(raw.audience.job_levels, undefined)
    const e = verifyExtraction(raw, page)
    assert.deepEqual(e.audience, {})
    assert.deepEqual(e.edition, {})
    const ok = verifyExtraction(parseRawExtraction({
        edition: { expo_hours: { value: 'Expo Hall opens 10:30 AM on Days 2 and 3', quote: 'Expo Hall opens 10:30 AM on Days 2 and 3' } },
        audience: { exhibitor_count: { value: 150, quote: '150+ Exhibitors' } },
    }).raw, page)
    assert.deepEqual(Object.keys(ok.edition), ['expo_hours'])
    assert.deepEqual(ok.audience.exhibitor_count?.value, 150)
    const heading = verifyExtraction(parseRawExtraction({ edition: { expo_hours: { value: 'Tue 10am - 5pm', quote: 'Exhibition Hours' } } }).raw, page)
    assert.deepEqual(heading.edition, {})
    assert.equal(isAttendeePass('Super Early Bird'), true)
    assert.equal(isAttendeePass('Regular Price'), true)
    assert.equal(isAttendeePass('Students Sponsorship'), false)
})

test('the same place written differently is not a change; month placeholders are filled', () => {
    assert.equal(samePlace('country', 'USA', 'United States'), true)
    assert.equal(samePlace('country', 'Canada', 'United States'), false)
    assert.equal(samePlace('venue', 'McCormick Place', 'McCormick Place Convention Center'), true)
    assert.equal(samePlace('venue', 'San Jose Convention Center', 'San Jose McEnery Convention Center'), true)
    assert.equal(samePlace('city', 'New York', 'New York City'), true)
    assert.equal(samePlace('city', 'California', 'San Francisco'), false)
    assert.equal(samePlace('venue', 'Hynes', 'Moscone Center'), false)
    const plan = planMerge(state({ edition: { start_date: '2027-10-01', end_date: null, date_precision: 'month', status: 'tba', city: 'Las Vegas', country: 'USA' } }), {
        ...emptyExtraction,
        edition: { start_date: located('2027-10-18'), end_date: located('2027-10-21'), country: located('United States') },
    })
    assert.deepEqual(plan.editionPatch, { start_date: '2027-10-18', end_date: '2027-10-21', date_precision: 'exact', status: 'announced' })
    assert.deepEqual(plan.changes, [])
    const moved = planMerge(state({ edition: { start_date: '2027-10-01', end_date: null, date_precision: 'month', status: 'tba', city: 'Las Vegas' } }), { ...emptyExtraction, edition: { start_date: located('2027-11-02') } })
    assert.deepEqual(moved.changes.map((c) => c.field_key), ['start_date'])
})

test('an edition happens in its own year; shares must be written percentages; a state is not a city', () => {
    const page = '[[page 1]]\nNeurIPS 2026 · December 6-13, 2026 · ICC Sydney\nIndustries: Cybersecurity, Finance, Healthcare, Retail\n36 % C-Suite/Senior Level Executives\nSan Francisco, California'
    const e = verifyExtraction(parseRawExtraction({
        edition: { start_date: { value: '2026-12-06', quote: 'December 6-13, 2026' }, end_date: { value: '2026-12-13', quote: 'December 6-13, 2026' }, city: { value: 'California', quote: 'San Francisco, California' } },
        audience: {
            industries: { value: [{ label: 'Cybersecurity', percent: 25 }, { label: 'Finance', percent: 25 }], quote: 'Industries: Cybersecurity, Finance, Healthcare, Retail' },
            job_levels: { value: [{ label: 'C-Suite/Senior Level Executives', percent: 36 }], quote: '36 % C-Suite/Senior Level Executives' },
        },
    }).raw, page, false, 0, 2027)
    assert.deepEqual(e.edition, {})
    assert.deepEqual(Object.keys(e.audience), ['job_levels'])
    const spill = verifyExtraction(parseRawExtraction({ edition: { end_date: { value: '2028-01-02', quote: 'December 30, 2027 - January 2, 2028' } } }).raw, '[[page 1]]\nDecember 30, 2027 - January 2, 2028', false, 0, 2027)
    assert.deepEqual(Object.keys(spill.edition), ['end_date'])
})

test('when the start date goes to review, the end date goes with it', () => {
    const plan = planMerge(state({ edition: { start_date: '2027-10-01', end_date: null, date_precision: 'month', status: 'tba', city: 'Boston' } }), {
        ...emptyExtraction,
        edition: { start_date: located('2027-12-06'), end_date: located('2027-12-08') },
    })
    assert.deepEqual(plan.editionPatch, {})
    assert.deepEqual(plan.changes.map((c) => [c.field_key, c.new_value]), [['start_date', '2027-12-06'], ['end_date', '2027-12-08']])
})

test('deadlines must belong to this edition', () => {
    const ed = { year: 2027, start: '2027-02-23', end: '2027-02-24', name: 'Healthcare & Life Sciences AI Summit 2027' }
    assert.equal(deadlineFitsEdition('2026-12-11', 'Register & Pay by December 11, 2026', ed), true)
    assert.equal(deadlineFitsEdition('2025-11-01', 'Early rate until November 1, 2025', ed), false)
    const neurips = { year: 2027, start: null, name: 'NeurIPS 2027' }
    assert.equal(deadlineFitsEdition('2026-11-04', 'Sponsor applications for NeurIPS 2026 close November 4, 2026.', neurips), false)
    assert.equal(deadlineFitsEdition('2027-05-15', 'Paper deadline May 15, 2027', neurips), true)
    assert.equal(deadlineFitsEdition('2027-05-15', "Abstracts for NeurIPS '27 due May 15", neurips), true)
    assert.equal(deadlineFitsEdition('2027-05-15', "NeurIPS '26 recap; next deadline May 15", neurips), false)
})

test('nothing is taken from a quote about another year of the same event', () => {
    const page = '[[page 1]]\nNeurIPS 2026 — Sydney ICC Sydney · December 6–12, 2026\nNeurIPS 2027 will be announced soon'
    const e = verifyExtraction(parseRawExtraction({
        edition: { city: { value: 'Sydney', quote: 'NeurIPS 2026 — Sydney ICC Sydney' }, venue: { value: 'ICC Sydney', quote: 'NeurIPS 2026 — Sydney ICC Sydney' } },
    }).raw, page, false, 0, 2027, { name: 'NeurIPS 2027' })
    assert.deepEqual(e.edition, {})
    assert.equal(mentionsOtherEdition('NeurIPS 2027 will be announced soon', { year: 2027, name: 'NeurIPS 2027' }), false)
    assert.equal(mentionsOtherEdition('Ai4 2026 recap', { year: 2027, name: 'Ai4 2027' }), true)
    assert.equal(mentionsOtherEdition('Las Vegas 2026', { year: 2027, name: 'Ai4 2027' }), false)
})

test('event name variants: full name, bracketed acronym, leading brand token', () => {
    assert.deepEqual(eventNameVariants('HIMSS Global Health Conference & Exhibition 2027').sort(), ['himss', 'himss global health conference & exhibition'])
    assert.deepEqual(eventNameVariants('Digital Infrastructure World (DIW) 2027').sort(), ['digital infrastructure world', 'diw'])
    assert.deepEqual(eventNameVariants('Ai4 2027'), ['ai4'])
    // A bracketed city is not a name; "The AI Summit" alone is too generic.
    assert.deepEqual(eventNameVariants('Gartner IT Symposium/Xpo (Orlando)'), ['gartner it symposium/xpo'])
    assert.deepEqual(eventNameVariants('The AI Summit New York'), ['ai summit new york'])
})

test('a file uploaded to the wrong event is caught and the right one suggested', () => {
    const others = [{ name: 'Ai4' }, { name: 'AMIA Annual Symposium' }, { name: 'The AI Summit New York' }]
    const deck = '[[page 1]]Ai4 2027 Sponsorship Opportunities. Las Vegas, The Venetian.[[page 2]]Why sponsor Ai4? Join the AI summit of the year.'
    assert.deepEqual(checkDocumentEvent(deck, { names: ['HIMSS Global Health Conference & Exhibition 2027', 'HIMSS Global Health Conference & Exhibition'] }, others),
        { mentioned: false, looks_like: 'Ai4' })
    assert.deepEqual(checkDocumentEvent(deck, { names: ['Ai4 2027', 'Ai4'] }, others), { mentioned: true, looks_like: null })
    // Whole words only: "ai4" inside another token does not count, and one passing mention is not enough to suggest.
    assert.deepEqual(checkDocumentEvent('Exhibitor kit for xai4b partners. Ai4 is also nice.', { names: ['HIMSS 2027'] }, others), { mentioned: false, looks_like: null })
    // The edition's own acronym counts as naming it.
    assert.equal(checkDocumentEvent('See you at HIMSS27? No: at HIMSS in Chicago.', { names: ['HIMSS Global Health Conference & Exhibition 2027'] }, others).mentioned, true)
})

test('official hotels: named in the quote, rates and dates stated there, links only when present', () => {
    const doc = 'HOTEL Ai4 discounted rate at The Venetian Resort: $159 per night plus $45 resort fee. Book by July 10, 2027 at https://book.passkey.com/go/ai4-2027. Also nearby: the LINQ.'
    const x = verifyExtraction(parseRawExtraction({
        hotels: [
            { name: 'The Venetian Resort', nightly_rate: 159, currency: 'USD', booking_deadline: '2027-07-10', booking_url: 'https://book.passkey.com/go/ai4-2027', quote: 'Ai4 discounted rate at The Venetian Resort: $159 per night plus $45 resort fee. Book by July 10, 2027' },
            // Invented rate and a link that is not in the text.
            { name: 'The LINQ Hotel', nightly_rate: 129, currency: 'USD', booking_url: 'https://linq.example/ai4', quote: 'Also nearby: the LINQ' },
            // Name not in its quote.
            { name: 'Wynn Las Vegas', quote: 'Ai4 discounted rate' },
        ],
    }).raw, doc, false, 0, 2027)
    assert.deepEqual(x.hotels.map((h) => [h.name, h.nightly_rate, h.booking_deadline, h.booking_url]), [['The Venetian Resort', 159, '2027-07-10', 'https://book.passkey.com/go/ai4-2027']])
    assert.equal(x.dropped, 2)
    assert.equal(hotelSupported({ name: 'Venetian', nightly_rate: 159, currency: null, quote: 'Venetian $159' }, doc), false)
    // Real page: the quote is about the room block, the hotel is named elsewhere on the page.
    const ptc = 'Hotel & Travel Hilton Hawaiian Village Waikiki Beach Resort 2005 Kalia Road Honolulu. Hotel The PTC’27 room block is fully booked.'
    assert.equal(hotelSupported({ name: 'Hilton Hawaiian Village Waikiki Beach Resort', quote: 'The PTC’27 room block is fully booked.' }, ptc), true)
    assert.equal(hotelSupported({ name: 'Halekulani', quote: 'The PTC’27 room block is fully booked.' }, ptc), false)
    assert.equal(extractionIsEmpty({ ...x, hotels: x.hotels }), false)

    // A crawl adds only hotels not yet listed, once each.
    const plan = planMerge({ ...state(), hotels: [{ name: 'the venetian resort' }] } as never, {
        ...emptyExtraction,
        hotels: [{ name: 'The Venetian Resort', quote: 'q', page: null }, { name: 'Caesars Forum', quote: 'q', page: null }, { name: 'caesars forum ', quote: 'q', page: null }],
    } as never)
    assert.deepEqual(plan.hotels.map((h) => h.name), ['Caesars Forum'])
})

test('housing pages are read before general venue pages', () => {
    const html = '<a href="/venue">Venue</a><a href="/housing">Hotels & Housing</a><a href="/sponsor">Sponsor</a>'
    assert.deepEqual(pickSitePages(html, 'https://ai4.io/').map((p) => p.kind), ['sponsor', 'hotel', 'venue'])
})
