import test from 'node:test'
import assert from 'node:assert/strict'
import {
    searchCriteriaSchema,
    type SearchCandidate,
} from '../src/lib/events/search-contract'
import {
    evaluateCandidate,
    mentionsTopic,
    nameSaysEventType,
    quoteNamesCountry,
    sameEventType,
} from '../src/lib/events/search-evaluation'
import {
    buildSearchQueries,
    discoveryInstructions,
    eventName,
    mergeCandidates,
    MAX_QUERIES,
} from '../src/lib/events/search-discovery'
import {
    siteIsNamedFor,
    valueSupported,
} from '../src/lib/events/search-research'

const criteria = (overrides = {}) =>
    searchCriteriaSchema.parse({ mode: 'discover', ...overrides })
const url = 'https://example.test/2027'
const now = '2026-12-08T12:00:00Z'
function candidate(values: Record<string, string>): SearchCandidate {
    return {
        id: crypto.randomUUID(),
        name: values.name ?? 'Example Event',
        website_url: url,
        sources: [
            {
                url,
                kind: 'official_edition',
                accessible: true,
                identityVerified: true,
                identityReason: 'Official edition',
                checkedAt: now,
            },
        ],
        warnings: [],
        fields: Object.fromEntries(
            Object.entries(values).map(([key, value]) => [
                key,
                [
                    {
                        value,
                        quote: value,
                        sourceUrl: url,
                        checkedAt: now,
                        status: 'verified' as const,
                    },
                ],
            ]),
        ),
    }
}
const base = {
    name: 'AI & Big Data Expo North America',
    start_date: '2027-06-16',
    end_date: '2027-06-17',
    country: 'United States',
    city: 'San Jose',
    description: 'Enterprise AI, big data and GPU infrastructure.',
    organizer: 'TechForge Media',
}

test('discover searches are plain sentences split by region and kind of event', () => {
    const queries = buildSearchQueries(
        criteria({
            query: 'AI and data center events',
            regions: ['North America', 'Europe'],
            attendance: 'in_person',
            eventTypes: ['Conference', 'Summit', 'Trade Show', 'Expo'],
            technologies: ['Artificial Intelligence', 'Data Center'],
            startDate: '2027-01-01',
            endDate: '2027-12-31',
        }),
    )
    assert.ok(queries.length > 1 && queries.length <= MAX_QUERIES)
    assert.ok(queries.every((q) => !q.trim().startsWith('{')))
    assert.ok(queries.some((q) => q.includes('in North America')))
    assert.ok(queries.some((q) => q.includes('in Europe')))
    assert.ok(queries.some((q) => /conferences or summits/.test(q)))
    assert.ok(queries.some((q) => /trade shows or expos/.test(q)))
    assert.ok(
        queries.every((q) =>
            q.includes('between January 2027 and December 2027'),
        ),
    )
    assert.ok(queries.every((q) => q.startsWith('in-person')))
    // Topics also get searches of their own when there is room.
    assert.ok(queries.some((q) => q.includes('Data Center events')))
})

test('a named event gets one search, and only it is asked for', () => {
    const c = criteria({ mode: 'specific', query: 'NVIDIA GTC 2027' })
    assert.deepEqual(buildSearchQueries(c), [
        'NVIDIA GTC 2027 - its current or next edition',
    ])
    assert.match(discoveryInstructions(c, '2026-12-08'), /Do not add similar/)
    assert.match(
        discoveryInstructions(criteria(), '2026-12-08'),
        /Never invent events/,
    )
})

test('merging takes turns between searches and drops repeats', () => {
    const e = (name: string, url: string | null = null) => ({
        name,
        url,
        organizer: null,
        organizer_url: null,
    })
    const merged = mergeCandidates(
        [
            [
                e('NVIDIA GTC 2027', 'https://www.nvidia.com/gtc/'),
                e('A1'),
                e('A2'),
            ],
            [e('NVIDIA GTC', 'https://www.nvidia.com/gtc'), e('B1')],
            [e('Other name', 'https://www.nvidia.com/gtc/'), e('C1')],
        ],
        4,
    )
    assert.deepEqual(
        merged.map((m) => m.name),
        ['NVIDIA GTC 2027', 'A1', 'B1', 'C1'],
    )
    assert.ok(merged.every((m) => m.id))
})

test('a US state or Canadian province after a city confirms the country', () => {
    assert.ok(quoteNamesCountry('San Jose McEnery Convention Center, CA', 'US'))
    assert.ok(
        quoteNamesCountry(
            'Moscone Center, San Francisco, California',
            'United States',
        ),
    )
    assert.ok(
        quoteNamesCountry('Metro Toronto Convention Centre, ON', 'Canada'),
    )
    assert.ok(quoteNamesCountry('ExCeL London, UK', 'United Kingdom'))
    assert.ok(quoteNamesCountry('Messe Hamburg, Germany', 'Germany'))
    // A state code without an address, or another country's address, proves nothing.
    assert.equal(quoteNamesCountry('CA', 'US'), false)
    assert.equal(quoteNamesCountry('ExCeL London', 'US'), false)
    assert.equal(quoteNamesCountry('Toronto, ON', 'US'), false)
    assert.equal(quoteNamesCountry('Join us in San Jose', 'US'), false)
    assert.equal(quoteNamesCountry('AI Expo North America', 'US'), false)
    assert.equal(quoteNamesCountry('Tbilisi, Georgia', 'US'), false)
    assert.ok(quoteNamesCountry('Atlanta, GA 30303', 'US'))
    assert.ok(
        quoteNamesCountry(
            'Walter E. Washington Convention Center, Washington, DC.',
            'US',
        ),
    )
    assert.ok(quoteNamesCountry('Las Vegas, NV, USA', 'US'))
    assert.ok(quoteNamesCountry('Held in the U.S. this June', 'United States'))
    assert.ok(valueSupported('country', 'US', 'San Jose, CA'))
    assert.equal(valueSupported('country', 'US', 'San Jose'), false)
})

test('in-person events reach strict without the page saying "in person"', () => {
    const c = candidate(base)
    assert.equal(
        evaluateCandidate(c, criteria(), '2026-12-08').category,
        'strict',
    )
    assert.equal(
        evaluateCandidate(
            c,
            criteria({ attendance: 'in_person' }),
            '2026-12-08',
        ).category,
        'strict',
    )
    // Without a confirmed venue city, in person stays unconfirmed.
    const noCity = candidate({ ...base, city: '' })
    delete noCity.fields.city
    assert.equal(
        evaluateCandidate(
            noCity,
            criteria({ attendance: 'in_person' }),
            '2026-12-08',
        ).category,
        'verification',
    )
    // A confirmed online event is still excluded from an in-person search, and vice versa.
    assert.equal(
        evaluateCandidate(
            candidate({ ...base, attendance: 'online' }),
            criteria({ attendance: 'in_person' }),
            '2026-12-08',
        ).category,
        'excluded',
    )
    assert.equal(
        evaluateCandidate(
            candidate({ ...base, attendance: 'hybrid' }),
            criteria({ attendance: 'online' }),
            '2026-12-08',
        ).category,
        'strict',
    )
    assert.equal(
        evaluateCandidate(c, criteria({ attendance: 'online' }), '2026-12-08')
            .category,
        'verification',
    )
})

test('topics match the words pages use, still as whole words', () => {
    assert.ok(mentionsTopic('AI & Big Data Expo', 'Artificial Intelligence'))
    assert.ok(mentionsTopic('GPU clusters and HPC', 'AI Infrastructure'))
    assert.ok(mentionsTopic('Data Centre World London', 'Data Center'))
    assert.ok(mentionsTopic('LLMs in production', 'Generative AI'))
    assert.equal(
        mentionsTopic('chair of oncology', 'Artificial Intelligence'),
        false,
    )
    assert.equal(
        mentionsTopic('Brain health forum', 'Artificial Intelligence'),
        false,
    )
    const c = candidate(base)
    assert.equal(
        evaluateCandidate(
            c,
            criteria({ technologies: ['AI Infrastructure', 'Robotics'] }),
            '2026-12-08',
        ).category,
        'strict',
    )
    assert.equal(
        evaluateCandidate(
            c,
            criteria({ includeAll: ['Robotics'] }),
            '2026-12-08',
        ).category,
        'excluded',
    )
})

test('summit counts as conference and expo as trade show, nothing wider', () => {
    assert.ok(sameEventType('Conference', 'Summit'))
    assert.ok(sameEventType('Trade Show', 'Expo'))
    assert.equal(sameEventType('Expo', 'Conference'), false)
    assert.equal(sameEventType('Workshop', 'Conference'), false)
    assert.equal(
        evaluateCandidate(
            candidate({ ...base, event_type: 'Expo' }),
            criteria({ eventTypes: ['Trade Show'] }),
            '2026-12-08',
        ).category,
        'strict',
    )
    assert.equal(
        evaluateCandidate(
            candidate({ ...base, event_type: 'Webinar' }),
            criteria({ eventTypes: ['Conference', 'Trade Show'] }),
            '2026-12-08',
        ).category,
        'excluded',
    )
})

test('an event with its own website is recognised by the home page title only', () => {
    assert.ok(
        siteIsNamedFor(
            '<title>ISC High Performance 2027 | Home</title>',
            'ISC High Performance 2027',
        ),
    )
    assert.ok(
        siteIsNamedFor(
            '<meta property="og:site_name" content="Data Center World">',
            'Data Center World 2027',
        ),
    )
    assert.ok(
        siteIsNamedFor('<title>Welcome to PTC&#39;27</title>', "PTC'27") ===
            false,
    )
    // A different, longer event and a page about the event are not its website.
    assert.equal(
        siteIsNamedFor('<title>Data Centre World</title>', 'Data Centre'),
        false,
    )
    assert.equal(
        siteIsNamedFor(
            '<title>Our guide to ISC High Performance 2027 - TechNews</title>',
            'ISC High Performance 2027',
        ),
        false,
    )
})

test('event names drop appended dates and places; the year may sit elsewhere in the quote', () => {
    assert.equal(
        eventName('NVIDIA GTC 2027 — San Jose, CA — March 15–18, 2027'),
        'NVIDIA GTC 2027',
    )
    assert.equal(
        eventName('DCD Connect | London 2027'),
        'DCD Connect | London 2027',
    )
    assert.equal(
        eventName('AGNTCon + MCPCon — The AI Agents Conference'),
        'AGNTCon + MCPCon — The AI Agents Conference',
    )
    assert.ok(
        valueSupported(
            'name',
            '2027 OCP Global Summit',
            'Beginning in 2027, the OCP Global Summit is moving to San Francisco',
        ),
    )
    assert.equal(
        valueSupported(
            'name',
            '2027 OCP Global Summit',
            'The OCP Global Summit 2026',
        ),
        false,
    )
})

test('a confirmed name can settle the event type; Hawai‘i counts as Hawaii', () => {
    assert.ok(
        nameSaysEventType('AI & Big Data Expo North America', 'Trade Show'),
    )
    assert.ok(nameSaysEventType('OCP Global Summit', 'Conference'))
    assert.equal(nameSaysEventType('Data Center World', 'Conference'), false)
    assert.equal(nameSaysEventType('AI & Big Data Expo', 'Conference'), false)
    const c = candidate({ ...base })
    assert.equal(
        evaluateCandidate(
            c,
            criteria({ eventTypes: ['Trade Show'] }),
            '2026-12-08',
        ).category,
        'strict',
    )
    const conference = candidate({ ...base, name: 'Data Center World' })
    assert.equal(
        evaluateCandidate(
            conference,
            criteria({ eventTypes: ['Conference'] }),
            '2026-12-08',
        ).category,
        'verification',
    )
    assert.ok(
        quoteNamesCountry(
            'Hilton Hawaiian Village Waikiki Beach Resort, Honolulu, Hawai‘i',
            'United States',
        ),
    )
})

test('a 2027 event whose page still shows 2026 dates is not excluded as ended', () => {
    const old = candidate({
        ...base,
        name: 'Oracle AI World 2027',
        start_date: '2026-10-13',
        end_date: '2026-10-16',
    })
    const result = evaluateCandidate(old, criteria(), '2026-12-09')
    assert.equal(result.category, 'verification')
    assert.equal(
        evaluateCandidate(
            old,
            criteria({ startDate: '2027-01-01', endDate: '2027-12-31' }),
            '2026-12-09',
        ).category,
        'verification',
    )
    // An edition named for the year that really has ended is still excluded.
    assert.equal(
        evaluateCandidate(
            candidate({
                ...base,
                name: 'Healthcare Summit 2026',
                start_date: '2026-12-03',
                end_date: '2026-12-03',
            }),
            criteria(),
            '2026-12-09',
        ).category,
        'excluded',
    )
})
