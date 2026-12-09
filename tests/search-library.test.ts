import test from 'node:test'
import assert from 'node:assert/strict'
import { searchCriteriaSchema } from '../src/lib/events/search-contract'
import {
    libraryMatches,
    libraryTopics,
    type LibraryEdition,
} from '../src/lib/events/search-library'
import {
    describeCriteria,
    mergeCandidates,
} from '../src/lib/events/search-discovery'

const criteria = (overrides = {}) =>
    searchCriteriaSchema.parse({ mode: 'discover', ...overrides })
const today = '2026-12-09'
function edition(
    over: Partial<LibraryEdition> = {},
    series = {},
): LibraryEdition {
    return {
        id: crypto.randomUUID(),
        name: 'Ai4 2027',
        year: 2027,
        start_date: '2027-08-02',
        end_date: '2027-08-05',
        city: 'Las Vegas',
        country: 'United States',
        attendance_mode: 'in_person',
        edition_url: 'https://ai4.io/vegas/',
        event_series: {
            name: 'Ai4',
            aliases: [],
            organizer: 'Ai4',
            website_url: 'https://ai4.io',
            categories: ['enterprise_ai'],
            description: 'The largest AI industry event in North America',
            ...series,
        },
        ...over,
    }
}

test('topics come from the filters and from the words of the request', () => {
    assert.deepEqual(
        libraryTopics(
            criteria({
                query: 'AI, AI infrastructure and data center conferences and expos in 2027',
            }),
        ),
        ['AI', 'AI infrastructure', 'data center'],
    )
    assert.deepEqual(
        libraryTopics(criteria({ query: 'AI conferences in Germany' })),
        ['AI'],
    )
    assert.deepEqual(
        libraryTopics(
            criteria({
                query: 'healthcare AI events',
                technologies: ['Generative AI'],
            }),
        ),
        ['Generative AI', 'healthcare AI'],
    )
    assert.deepEqual(libraryTopics(criteria()), [])
})

test('library events must fit dates, place, attendance and topics', () => {
    const c = criteria({
        query: 'AI and data center events',
        regions: ['North America', 'Europe'],
        startDate: '2027-01-01',
        endDate: '2027-12-31',
    })
    const topics = libraryTopics(c)
    assert.ok(libraryMatches(edition(), c, topics, today))
    // Dates not announced yet still count when the edition year is in range.
    assert.ok(
        libraryMatches(
            edition({ start_date: null, end_date: null }),
            c,
            topics,
            today,
        ),
    )
    assert.equal(
        libraryMatches(
            edition({ year: 2028, start_date: null, end_date: null }),
            c,
            topics,
            today,
        ),
        false,
    )
    assert.equal(
        libraryMatches(edition({ country: 'Singapore' }), c, topics, today),
        false,
    )
    // An unknown country is kept for checking rather than dropped.
    assert.ok(libraryMatches(edition({ country: null }), c, topics, today))
    assert.equal(
        libraryMatches(
            edition(
                {},
                {
                    name: 'FETC',
                    categories: ['education'],
                    description: 'Education technology',
                },
            ),
            c,
            topics,
            today,
        ),
        false,
    )
    // Topic synonyms reach categories: ai_infrastructure covers data centers and GPUs.
    assert.ok(
        libraryMatches(
            edition(
                { name: 'PTC 2027' },
                {
                    name: 'PTC',
                    categories: ['ai_infrastructure'],
                    description: 'Pacific telecom',
                },
            ),
            criteria({ technologies: ['AI Infrastructure'] }),
            ['AI Infrastructure'],
            today,
        ),
    )
    assert.equal(
        libraryMatches(
            edition({ attendance_mode: 'online' }),
            criteria({ attendance: 'in_person' }),
            [],
            today,
        ),
        false,
    )
    // Without dates in the search, only editions that have not ended are taken.
    assert.equal(
        libraryMatches(
            edition({
                start_date: '2026-08-02',
                end_date: '2026-08-05',
                year: 2026,
            }),
            criteria(),
            [],
            today,
        ),
        false,
    )
})

test('library events come first and repeats of their names are dropped', () => {
    const e = (name: string, url: string | null = null) => ({
        name,
        url,
        organizer: null,
        organizer_url: null,
    })
    const merged = mergeCandidates(
        [
            [e('AI Summit London 2027'), e('ISC High Performance 2027')],
            [e('5th Data Centre Design Summit'), e('HumanX 2027')],
        ],
        10,
        [e('The AI Summit London 2027'), e('Data Centre Design Summit')],
    )
    assert.deepEqual(
        merged.map((m) => m.name),
        [
            'The AI Summit London 2027',
            'Data Centre Design Summit',
            'ISC High Performance 2027',
            'HumanX 2027',
        ],
    )
})

test('the planner is told every condition in words', () => {
    const text = describeCriteria(
        criteria({
            query: 'AI conferences',
            regions: ['Europe'],
            attendance: 'in_person',
            startDate: '2027-01-01',
            endDate: '2027-12-31',
            exclude: ['crypto'],
        }),
    )
    for (const part of [
        'Request: AI conferences',
        'Regions: Europe',
        'Attendance: in_person',
        'Dates: 2027-01-01 to 2027-12-31',
        'Not about: crypto',
    ])
        assert.ok(text.includes(part), part)
})
