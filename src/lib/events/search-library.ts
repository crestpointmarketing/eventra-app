import type { SupabaseClient } from '@supabase/supabase-js'
import type { SearchCriteria } from './search-contract'
import type { CandidateSeed } from './search-discovery'
import {
    countryName,
    hasPhrase,
    mentionsTopic,
    normalized,
} from './search-evaluation'
import { isPlaceName, regionOf } from './regions'

// Events already in the Eventra Library are added to Discover results first:
// they were reviewed by people, and finding them costs no web search. They are
// still checked against their official pages like every other candidate.

export const MAX_LIBRARY_CANDIDATES = 40

export type LibraryEdition = {
    id: string
    name: string
    year: number | null
    start_date: string | null
    end_date: string | null
    city: string | null
    country: string | null
    attendance_mode: string | null
    edition_url: string | null
    event_series: {
        name: string
        aliases: string[] | null
        organizer: string | null
        website_url: string | null
        categories: string[] | null
        description: string | null
    } | null
}

// Words in a free-text request that describe the kind of event or the time, not the topic.
const NOT_TOPICS = new Set([
    'conference',
    'conferences',
    'summit',
    'summits',
    'expo',
    'expos',
    'exhibition',
    'exhibitions',
    'trade',
    'show',
    'shows',
    'tradeshow',
    'tradeshows',
    'event',
    'events',
    'forum',
    'forums',
    'congress',
    'meeting',
    'meetings',
    'symposium',
    'convention',
    'conventions',
    'fair',
    'fairs',
    'workshop',
    'workshops',
    'webinar',
    'webinars',
    'in',
    'at',
    'on',
    'for',
    'the',
    'of',
    'to',
    'with',
    'about',
    'upcoming',
    'next',
    'this',
    'year',
    'major',
    'top',
    'best',
    'big',
    'leading',
    'key',
    'all',
    'any',
    'and',
    'or',
    'january',
    'february',
    'march',
    'april',
    'may',
    'june',
    'july',
    'august',
    'september',
    'october',
    'november',
    'december',
    'in-person',
    'person',
    'online',
    'virtual',
    'hybrid',
    'us',
    'usa',
    'uk',
])

/**
 * Topics of a search: the chosen industries and technologies plus the subjects
 * written in the request ("AI, AI infrastructure and data center conferences
 * in 2027" → AI, AI infrastructure, data center).
 */
export function libraryTopics(criteria: SearchCriteria): string[] {
    const fromText = criteria.query
        .split(/,|;|\/|&|\+|\band\b|\bor\b|\bin\b|\bfor\b|\bon\b/i)
        .map((part) =>
            part
                .split(/\s+/)
                .filter(
                    (w) =>
                        w &&
                        !/^\d+$/.test(w) &&
                        !NOT_TOPICS.has(w.toLowerCase().replace(/[().]/g, '')),
                )
                .join(' ')
                .replace(/[()]/g, '')
                .trim(),
        )
        .filter(
            (t) =>
                t.length >= 2 &&
                !isPlaceName(countryName(t)) &&
                !isPlaceName(normalized(t)),
        )
    const all = [
        ...criteria.technologies,
        ...criteria.industries,
        ...criteria.includeAny,
        ...criteria.includeAll,
        ...fromText,
    ]
    const seen = new Set<string>()
    return all.filter((t) => {
        const key = normalized(t)
        if (!key || seen.has(key)) return false
        seen.add(key)
        return true
    })
}

function overlapsDates(e: LibraryEdition, c: SearchCriteria, today: string) {
    const start = e.start_date
    const end = e.end_date ?? e.start_date
    if (c.startDate || c.endDate) {
        if (start && end)
            return (
                (!c.startDate || end >= c.startDate) &&
                (!c.endDate || start <= c.endDate)
            )
        // Dates not announced yet: the edition year must fall inside the range.
        if (!e.year) return false
        return (
            (!c.startDate || e.year >= Number(c.startDate.slice(0, 4))) &&
            (!c.endDate || e.year <= Number(c.endDate.slice(0, 4)))
        )
    }
    if (c.includePast) return true
    if (end) return end >= today
    return !!e.year && e.year >= Number(today.slice(0, 4))
}

/** Whether a Library edition fits the search well enough to be checked. */
export function libraryMatches(
    e: LibraryEdition,
    c: SearchCriteria,
    topics: string[],
    today: string,
) {
    if (!overlapsDates(e, c, today)) return false
    const country = e.country ? countryName(e.country) : null
    if (c.country && country && country !== countryName(c.country)) return false
    if (c.city && e.city && normalized(e.city) !== normalized(c.city))
        return false
    if (c.regions.length && country) {
        const region = regionOf(country)
        if (region && !c.regions.includes(region)) return false
    }
    const mode = e.attendance_mode ? normalized(e.attendance_mode) : null
    if (c.attendance === 'in_person' && mode === 'online') return false
    if (c.attendance === 'online' && mode === 'in person') return false
    const s = e.event_series
    const text = [
        e.name,
        s?.name,
        ...(s?.aliases ?? []),
        ...(s?.categories ?? []).map((x) => x.replace(/_/g, ' ')),
        s?.description,
        s?.organizer,
    ]
        .filter(Boolean)
        .join(' ')
    if (c.exclude.some((x) => hasPhrase(text, x))) return false
    if (c.organizer && s?.organizer && !hasPhrase(s.organizer, c.organizer))
        return false
    return !topics.length || topics.some((t) => mentionsTopic(text, t))
}

/** Library editions that fit the search, soonest first. */
export async function librarySeeds(
    db: SupabaseClient,
    criteria: SearchCriteria,
    today = new Date().toISOString().slice(0, 10),
): Promise<Omit<CandidateSeed, 'id'>[]> {
    if (criteria.mode !== 'discover') return []
    const { data, error } = await db
        .from('event_editions')
        .select(
            'id, name, year, start_date, end_date, city, country, attendance_mode, edition_url, event_series(name, aliases, organizer, website_url, categories, description)',
        )
        .order('start_date', { ascending: true, nullsFirst: false })
        .limit(2000)
    if (error || !data) return []
    const topics = libraryTopics(criteria)
    return (data as unknown as LibraryEdition[])
        .filter((e) => libraryMatches(e, criteria, topics, today))
        .slice(0, MAX_LIBRARY_CANDIDATES)
        .map((e) => ({
            name: e.name,
            url: e.edition_url ?? e.event_series?.website_url ?? null,
            organizer: e.event_series?.organizer ?? null,
            organizer_url: null,
        }))
}
