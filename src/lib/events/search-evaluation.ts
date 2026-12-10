import { advancedChecks } from './search-advanced'
import { advancedSearchSchema, ADVANCED_SEARCH_FIELDS } from './search-contract'
import { regionOf } from './regions'
import {
    CORE_SEARCH_FIELDS,
    PROFILE_FIELDS,
    SEARCH_FIELDS,
    SOURCE_PRIORITY,
    type SearchCandidate,
    type SearchCriteria,
    type SearchField,
    type SearchResult,
    type SearchSource,
    type FieldEvidence,
    type ResolvedField,
    type CriterionResult,
} from './search-contract'

export function normalized(value: string) {
    return value
        .normalize('NFKC')
        .toLocaleLowerCase('en')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim()
        .replace(/\s+/g, ' ')
}
export function countryName(value: string) {
    const text = normalized(value)
    const aliases: Record<string, string> = {
        us: 'united states',
        usa: 'united states',
        'united states of america': 'united states',
        美国: 'united states',
        uk: 'united kingdom',
        英国: 'united kingdom',
        加拿大: 'canada',
        中国: 'china',
    }
    return aliases[text] ?? text
}
export function hasPhrase(text: string, phrase: string) {
    const a = normalized(text),
        b = normalized(phrase)
    if (!b) return false
    return /[\u3400-\u9fff]/u.test(b)
        ? a.includes(b)
        : ` ${a} `.includes(` ${b} `)
}
// Other ways pages name the topics offered in the search filters. Matching is
// still whole-word on confirmed text, so "AI" never matches inside "chair".
const TOPIC_TERMS: Record<string, string[]> = {
    'artificial intelligence': ['artificial intelligence', 'AI'],
    'machine learning': ['machine learning', 'ML', 'deep learning'],
    'generative ai': [
        'generative AI',
        'GenAI',
        'Gen AI',
        'LLM',
        'LLMs',
        'large language models',
    ],
    'ai infrastructure': [
        'AI infrastructure',
        'AI infra',
        'GPU',
        'GPUs',
        'HPC',
        'high performance computing',
        'supercomputing',
        'accelerated computing',
        'AI compute',
        'AI data center',
        'AI data centers',
        'AI factories',
    ],
    'data center': [
        'data center',
        'data centers',
        'data centre',
        'data centres',
        'datacenter',
        'datacenters',
        'datacentre',
    ],
    'cloud computing': ['cloud computing', 'cloud'],
    'computer vision': ['computer vision', 'machine vision'],
    'data analytics': [
        'data analytics',
        'analytics',
        'big data',
        'data science',
    ],
    robotics: ['robotics', 'robots', 'robot'],
}
export function mentionsTopic(text: string, topic: string) {
    return (TOPIC_TERMS[normalized(topic)] ?? [topic]).some((t) =>
        hasPhrase(text, t),
    )
}
const EVENT_TYPE_GROUPS = [
    ['conference', 'summit', 'congress', 'forum', 'symposium', 'convention'],
    ['trade show', 'expo', 'exhibition', 'trade fair', 'tradeshow'],
]
/** Organizers call the same kind of event a summit or a conference, an expo or a trade show. */
export function sameEventType(wanted: string, actual: string) {
    const a = normalized(wanted),
        b = normalized(actual)
    return (
        a === b || EVENT_TYPE_GROUPS.some((g) => g.includes(a) && g.includes(b))
    )
}
/** Whether the event's own name calls it this kind of event. */
export function nameSaysEventType(name: string, type: string) {
    const wanted = normalized(type)
    const group = EVENT_TYPE_GROUPS.find((g) => g.includes(wanted)) ?? [wanted]
    return group.some(
        (word) => hasPhrase(name, word) || hasPhrase(name, word + 's'),
    )
}
function attendanceMatches(wanted: string, actual: string) {
    const value = normalized(actual).replace(/ /g, '_')
    // A hybrid event can be attended either way.
    return value === wanted || value === 'hybrid'
}
const US_STATES: Record<string, string> = {
    AL: 'Alabama',
    AK: 'Alaska',
    AZ: 'Arizona',
    AR: 'Arkansas',
    CA: 'California',
    CO: 'Colorado',
    CT: 'Connecticut',
    DE: 'Delaware',
    FL: 'Florida',
    GA: 'Georgia',
    HI: 'Hawaii',
    ID: 'Idaho',
    IL: 'Illinois',
    IN: 'Indiana',
    IA: 'Iowa',
    KS: 'Kansas',
    KY: 'Kentucky',
    LA: 'Louisiana',
    ME: 'Maine',
    MD: 'Maryland',
    MA: 'Massachusetts',
    MI: 'Michigan',
    MN: 'Minnesota',
    MS: 'Mississippi',
    MO: 'Missouri',
    MT: 'Montana',
    NE: 'Nebraska',
    NV: 'Nevada',
    NH: 'New Hampshire',
    NJ: 'New Jersey',
    NM: 'New Mexico',
    NY: 'New York',
    NC: 'North Carolina',
    ND: 'North Dakota',
    OH: 'Ohio',
    OK: 'Oklahoma',
    OR: 'Oregon',
    PA: 'Pennsylvania',
    RI: 'Rhode Island',
    SC: 'South Carolina',
    SD: 'South Dakota',
    TN: 'Tennessee',
    TX: 'Texas',
    UT: 'Utah',
    VT: 'Vermont',
    VA: 'Virginia',
    WA: 'Washington',
    WV: 'West Virginia',
    WI: 'Wisconsin',
    WY: 'Wyoming',
    DC: 'District of Columbia',
}
const CA_PROVINCES: Record<string, string> = {
    AB: 'Alberta',
    BC: 'British Columbia',
    MB: 'Manitoba',
    NB: 'New Brunswick',
    NL: 'Newfoundland and Labrador',
    NS: 'Nova Scotia',
    ON: 'Ontario',
    PE: 'Prince Edward Island',
    QC: 'Quebec',
    SK: 'Saskatchewan',
}
const COUNTRY_WORDS: Record<string, string[]> = {
    'united states': ['United States', 'United States of America'],
    'united kingdom': [
        'United Kingdom',
        'England',
        'Scotland',
        'Wales',
        'Great Britain',
    ],
    canada: ['Canada'],
}
// Abbreviations count only in capitals: "US" names a country, "join us" does not.
const COUNTRY_ABBREVIATIONS: Record<string, RegExp> = {
    'united states': /(?:^|[^\w.])(?:USA|U\.S\.A\.|U\.S\.|US)(?![\w])/,
    'united kingdom': /(?:^|[^\w.])(?:UK|U\.K\.)(?![\w])/,
}
/**
 * Whether a quoted address names the country. A US state or Canadian province
 * written after a city ("San Jose, CA", "Toronto, Ontario") names the country
 * as surely as the country itself; a state code anywhere else does not.
 */
export function quoteNamesCountry(text: string, country: string) {
    const quote = text.replace(/(?<=\p{L})['‘’ʻ](?=\p{L})/gu, '')
    const name = countryName(country)
    if (
        (COUNTRY_WORDS[name] ?? [country, name]).some((w) =>
            hasPhrase(quote, w),
        ) ||
        COUNTRY_ABBREVIATIONS[name]?.test(quote)
    )
        return true
    const regions =
        name === 'united states'
            ? US_STATES
            : name === 'canada'
              ? CA_PROVINCES
              : null
    if (!regions) return false
    return Object.entries(regions).some(([code, full]) =>
        // "Tbilisi, Georgia" is a country, so a written-out Georgia does not count.
        new RegExp(
            `,\\s*(?:${code}${code === 'GA' ? '' : '|' + full})(?![\\w.]\\w)\\b`,
        ).test(quote),
    )
}
export function isDate(value: string | null): value is string {
    return (
        !!value &&
        /^\d{4}-\d{2}-\d{2}$/.test(value) &&
        !Number.isNaN(Date.parse(value)) &&
        new Date(value).toISOString().slice(0, 10) === value
    )
}
/** A quote must be checked against retrieved text before it can become evidence. HTTP success is insufficient. */
export function validateEvidence(
    evidence: FieldEvidence,
    source: SearchSource,
    pageText: string,
): FieldEvidence {
    const quote = normalized(evidence.quote)
    const grounded = quote.length >= 8 && normalized(pageText).includes(quote)
    return {
        ...evidence,
        sourceUrl: source.url,
        checkedAt: source.checkedAt,
        status:
            grounded &&
            source.accessible &&
            source.identityVerified &&
            SOURCE_PRIORITY[source.kind] <= 2 &&
            evidence.status === 'verified'
                ? 'verified'
                : evidence.status === 'inferred' && grounded
                  ? 'inferred'
                  : 'unverified',
    }
}
export function resolveField(
    evidence: FieldEvidence[],
    sources: SearchSource[],
): ResolvedField {
    const eligible = evidence
        .filter((e) => e.value.trim())
        .map((e) => {
            const source = sources.find((s) => s.url === e.sourceUrl)
            return {
                ...e,
                status:
                    e.status === 'verified' &&
                    (!source?.accessible ||
                        !source.identityVerified ||
                        SOURCE_PRIORITY[source.kind] > 2)
                        ? ('unverified' as const)
                        : e.status,
            }
        })
    const verified = eligible.filter((e) => e.status === 'verified')
    // Retain contradictory official claims instead of silently selecting the model's preferred value.
    if (new Set(verified.map((e) => normalized(e.value))).size > 1)
        return { value: null, status: 'conflict', evidence: eligible }
    const ranked = [...eligible].sort(
        (a, b) =>
            Number(b.status === 'verified') - Number(a.status === 'verified') ||
            SOURCE_PRIORITY[
                sources.find((s) => s.url === a.sourceUrl)?.kind ?? 'discovery'
            ] -
                SOURCE_PRIORITY[
                    sources.find((s) => s.url === b.sourceUrl)?.kind ??
                        'discovery'
                ],
    )
    const best = ranked[0]
    return {
        value: best?.value ?? null,
        status: best?.status ?? 'unknown',
        evidence: eligible,
    }
}
export function evaluateCandidate(
    candidate: SearchCandidate,
    criteria: SearchCriteria,
    today = new Date().toISOString().slice(0, 10),
): SearchResult {
    const resolved = Object.fromEntries(
        SEARCH_FIELDS.map((field) => [
            field,
            resolveField(candidate.fields[field] ?? [], candidate.sources),
        ]),
    ) as Record<SearchField, ResolvedField>
    const checks: CriterionResult[] = []
    const add = (
        key: string,
        label: string,
        status: CriterionResult['status'],
    ) => checks.push({ key, label, status })
    const compare = (
        field: SearchField,
        desired: string,
        label: string,
        transform = normalized,
    ) => {
        if (!desired) return
        const actual = resolved[field]
        add(
            field,
            label,
            actual.status !== 'verified'
                ? 'unknown'
                : transform(actual.value ?? '') === transform(desired)
                  ? 'matched'
                  : 'failed',
        )
    }
    // Whether an event is online or in person is checked only when the search asks;
    // organizers rarely write "in person" on their pages.
    for (const field of ['name', 'start_date', 'end_date'] as const)
        add(
            `evidence:${field}`,
            `Confirmed ${field.replaceAll('_', ' ')}`,
            resolved[field].status === 'verified' ? 'matched' : 'unknown',
        )
    if (
        resolved.attendance.value !== 'online' ||
        resolved.attendance.status !== 'verified'
    ) {
        for (const field of ['country', 'city'] as const)
            add(
                `evidence:${field}`,
                `Confirmed ${field}`,
                resolved[field].status === 'verified' ? 'matched' : 'unknown',
            )
    }
    const start = resolved.start_date,
        end = resolved.end_date
    const validDates =
        isDate(start.value) && isDate(end.value) && start.value <= end.value
    const confirmedDates =
        validDates && start.status === 'verified' && end.status === 'verified'
    if (!validDates) add('dates', 'Valid edition dates', 'unknown')
    // "Oracle AI World 2027" whose site still shows the 2026 dates: those dates
    // belong to the previous edition, so they say nothing about this one.
    const editionYear = Math.max(
        0,
        ...[candidate.name, resolved.name.value ?? '']
            .flatMap((n) => n.match(/\b20\d{2}\b/g) ?? [])
            .map(Number),
    )
    const previousEditionDates =
        editionYear > 0 &&
        [start.value, end.value].some(
            (d) => isDate(d) && Number(d.slice(0, 4)) < editionYear,
        )
    if (!criteria.includePast)
        add(
            'upcoming',
            'Event has not ended',
            previousEditionDates
                ? 'unknown'
                : isDate(end.value) && end.value < today
                  ? 'failed'
                  : confirmedDates
                    ? 'matched'
                    : 'unknown',
        )
    if (criteria.startDate || criteria.endDate)
        add(
            'dateRange',
            'Event overlaps requested dates',
            previousEditionDates
                ? 'unknown'
                : confirmedDates
                  ? (!criteria.startDate || end.value! >= criteria.startDate) &&
                    (!criteria.endDate || start.value! <= criteria.endDate)
                      ? 'matched'
                      : 'failed'
                  : 'unknown',
        )
    compare(
        'country',
        criteria.country,
        `Country: ${criteria.country}`,
        countryName,
    )
    if (
        criteria.regions.length &&
        !(
            resolved.attendance.status === 'verified' &&
            resolved.attendance.value === 'online'
        )
    ) {
        const region =
            resolved.country.status === 'verified'
                ? regionOf(countryName(resolved.country.value ?? ''))
                : null
        add(
            'regions',
            `Region: ${criteria.regions.join(' or ')}`,
            !region
                ? 'unknown'
                : criteria.regions.includes(region)
                  ? 'matched'
                  : 'failed',
        )
    }
    compare('state', criteria.state, `State / province: ${criteria.state}`)
    compare('city', criteria.city, `City: ${criteria.city}`)
    if (criteria.attendance !== 'any') {
        const actual = resolved.attendance
        add(
            'attendance',
            `Attendance: ${criteria.attendance}`,
            actual.status === 'verified'
                ? attendanceMatches(criteria.attendance, actual.value ?? '')
                    ? 'matched'
                    : 'failed'
                : // A confirmed venue city means people meet in person; it says nothing about an online option.
                  criteria.attendance === 'in_person' &&
                    actual.status !== 'conflict' &&
                    resolved.city.status === 'verified'
                  ? 'matched'
                  : 'unknown',
        )
    }
    compare('organizer', criteria.organizer, `Organizer: ${criteria.organizer}`)
    if (criteria.eventTypes.length)
        add(
            'eventTypes',
            'Selected event type',
            resolved.event_type.status === 'verified'
                ? criteria.eventTypes.some((t) =>
                      sameEventType(t, resolved.event_type.value!),
                  )
                    ? 'matched'
                    : 'failed'
                : // A confirmed name that says what the event is ("… Expo", "… Summit") settles it.
                  resolved.name.status === 'verified' &&
                    criteria.eventTypes.some((t) =>
                        nameSaysEventType(resolved.name.value ?? '', t),
                    )
                  ? 'matched'
                  : 'unknown',
        )
    const searchable = ['name', 'description', 'organizer'] as const
    const text = searchable.map((f) => resolved[f].value ?? '').join(' ')
    const verifiedText = searchable
        .filter((f) => resolved[f].status === 'verified')
        .map((f) => resolved[f].value ?? '')
        .join(' ')
    const fullTextVerified = searchable.every(
        (f) => resolved[f].status === 'verified',
    )
    const terms = (key: string, values: string[], all: boolean) => {
        if (!values.length) return
        const fn = (haystack: string) =>
            all
                ? values.every((v) => mentionsTopic(haystack, v))
                : values.some((v) => mentionsTopic(haystack, v))
        add(
            key,
            `${key}: ${values.join(all ? ' AND ' : ' OR ')}`,
            fn(verifiedText)
                ? 'matched'
                : fullTextVerified && !fn(text)
                  ? 'failed'
                  : 'unknown',
        )
    }
    terms('includeAny', criteria.includeAny, false)
    terms('includeAll', criteria.includeAll, true)
    terms(
        'topics',
        [...criteria.industries, ...criteria.technologies],
        criteria.topicOperator === 'AND',
    )
    if (criteria.exclude.length)
        add(
            'exclude',
            `Exclude: ${criteria.exclude.join(', ')}`,
            criteria.exclude.some((v) => hasPhrase(text, v))
                ? 'failed'
                : fullTextVerified
                  ? 'matched'
                  : 'unknown',
        )
    if (criteria.mode === 'specific' && criteria.query) {
        const year = criteria.query.match(/\b20\d{2}\b/)?.[0]
        const name = criteria.query.replace(/\b20\d{2}\b/g, '').trim()
        if (name) terms('specific', [name], true)
        if (year)
            add(
                'editionYear',
                `Edition year: ${year}`,
                !confirmedDates
                    ? 'unknown'
                    : start.value!.slice(0, 4) <= year &&
                        end.value!.slice(0, 4) >= year
                      ? 'matched'
                      : 'failed',
            )
    }
    if (criteria.audience)
        add(
            'audience',
            `Audience: ${criteria.audience}`,
            resolved.audience.status !== 'verified'
                ? 'unknown'
                : hasPhrase(resolved.audience.value!, criteria.audience)
                  ? 'matched'
                  : 'failed',
        )
    const advanced = criteria.advanced ?? advancedSearchSchema.parse({})
    for (const check of checks) {
        if (check.key === 'organizer')
            check.required = advanced.organizerRule === 'require'
        if (check.key === 'audience') {
            check.required = advanced.audienceRule === 'require'
            if (
                !check.required &&
                !advanced.officiallyStatedAudience &&
                resolved.audience.status === 'inferred' &&
                hasPhrase(resolved.audience.value || '', criteria.audience)
            )
                check.status = 'matched'
        }
    }
    checks.push(...advancedChecks(criteria, resolved, today))
    const hardChecks = checks.filter((c) => c.required !== false)
    const conflicts = SEARCH_FIELDS.filter(
        (f) => resolved[f].status === 'conflict',
    ).map((f) => `Conflicting ${f.replaceAll('_', ' ')}`)
    const reasons = [
        ...checks
            .filter((c) => c.status !== 'matched')
            .map(
                (c) =>
                    `${c.required === false ? 'Preference ' + (c.status === 'failed' ? 'not met' : 'unconfirmed') : c.status === 'failed' ? 'Excluded' : 'Needs verification'}: ${c.label}`,
            ),
        ...conflicts,
        ...candidate.warnings,
    ]
    const category = hardChecks.some((c) => c.status === 'failed')
        ? 'excluded'
        : hardChecks.some((c) => c.status === 'unknown') ||
            SEARCH_FIELDS.some(
                (f) =>
                    ![...ADVANCED_SEARCH_FIELDS, ...PROFILE_FIELDS].includes(
                        f as never,
                    ) &&
                    f !== 'organizer' &&
                    f !== 'audience' &&
                    resolved[f].status === 'conflict',
            ) ||
            candidate.warnings.length
          ? 'verification'
          : 'strict'
    const official = candidate.sources.find(
        (s) =>
            s.accessible && s.identityVerified && SOURCE_PRIORITY[s.kind] <= 2,
    )
    const series =
        resolved.series.status === 'verified'
            ? resolved.series.value
            : resolved.name.status === 'verified'
              ? resolved.name.value?.replace(/\b20\d{2}\b/g, '').trim()
              : null
    const organizer =
        resolved.organizer.status === 'verified'
            ? resolved.organizer.value
            : null
    const seriesKey =
        series && organizer && official
            ? `${normalized(series)}|${normalized(organizer)}|${new URL(official.url).hostname.replace(/^www\./, '')}`
            : null
    const editionKey =
        seriesKey && confirmedDates
            ? `${seriesKey}|${start.value}|${end.value}`
            : null
    return {
        ...candidate,
        resolved,
        category,
        reasons,
        criteria: checks,
        seriesKey,
        editionKey,
        evidenceStatus: CORE_SEARCH_FIELDS.every(
            (field) => resolved[field].status === 'verified',
        )
            ? 'Verified'
            : CORE_SEARCH_FIELDS.some((f) => resolved[f].status === 'verified')
              ? 'Partial'
              : 'Unverified',
        unknownCount: CORE_SEARCH_FIELDS.filter(
            (f) => resolved[f].status !== 'verified',
        ).length,
    }
}
export function deduplicateResults(results: SearchResult[]) {
    const seen = new Map<string, string>()
    return results.map((result) => {
        if (!result.editionKey) return result
        const duplicateOf = seen.get(result.editionKey)
        if (duplicateOf)
            return {
                ...result,
                category: 'excluded' as const,
                duplicateOf,
                reasons: [
                    ...result.reasons,
                    'Duplicate of the same event edition',
                ],
            }
        seen.set(result.editionKey, result.id)
        return result
    })
}
