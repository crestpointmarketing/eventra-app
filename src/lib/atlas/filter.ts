import { TOOK_PART, editionTiming, type AtlasEdition, type ParticipationStage, type ParticipationType } from './types'

export type TimingTab = 'upcoming' | 'past' | 'undated' | 'all'
export type ParticipationFilter = 'all' | 'took_part' | 'deciding' | 'watching' | 'passed' | 'untracked'

export interface AtlasFilterState {
    tab: TimingTab
    q: string
    category: string
    participation: ParticipationFilter
    year: string
    needsInfo: boolean
    toReview: boolean
}

export const DEFAULT_FILTERS: AtlasFilterState = { tab: 'upcoming', q: '', category: 'all', participation: 'all', year: 'all', needsInfo: false, toReview: false }

interface Row extends Pick<AtlasEdition, 'name' | 'year' | 'start_date' | 'end_date' | 'date_precision' | 'status' | 'city' | 'country' | 'venue'> {
    series: { name: string; organizer: string | null; categories: string[] } | null
    participation: { participation_type: ParticipationType; stage: ParticipationStage } | null
    missing: string[]
    toReview?: number
}

export function participationBucket(p: Row['participation']): Exclude<ParticipationFilter, 'all'> {
    if (!p) return 'untracked'
    if (TOOK_PART.includes(p.participation_type)) return 'took_part'
    if (p.participation_type === 'watching') return p.stage === 'pending' ? 'deciding' : 'watching'
    return 'passed'
}

function normalize(text: string) {
    return text.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

/** Applies every filter except the timing tab, so tab counts can be shown for the current search. */
export function matchesFilters(row: Row, f: AtlasFilterState) {
    if (f.category !== 'all' && !row.series?.categories.includes(f.category)) return false
    if (f.participation !== 'all' && participationBucket(row.participation) !== f.participation) return false
    if (f.year !== 'all' && String(row.year) !== f.year) return false
    if (f.needsInfo && row.missing.length === 0) return false
    if (f.toReview && !row.toReview) return false
    const terms = normalize(f.q).split(/\s+/).filter(Boolean)
    if (terms.length) {
        const haystack = normalize([row.name, row.series?.name, row.series?.organizer, row.city, row.country, row.venue].filter(Boolean).join(' '))
        if (!terms.every((t) => haystack.includes(t))) return false
    }
    return true
}

/** Upcoming soonest first, past most recent first, undated by year then name. */
export function sortForTab<T extends Row>(rows: T[], tab: TimingTab, today: string): T[] {
    const key = (r: T) => r.start_date ?? `${r.year}-12-31`
    return [...rows].sort((a, b) => {
        if (tab === 'past') return key(b).localeCompare(key(a)) || a.name.localeCompare(b.name)
        if (tab === 'all') {
            const order = { upcoming: 0, undated: 1, past: 2 }
            const ta = order[editionTiming(a, today)], tb = order[editionTiming(b, today)]
            if (ta !== tb) return ta - tb
            return ta === 2 ? key(b).localeCompare(key(a)) : key(a).localeCompare(key(b)) || a.name.localeCompare(b.name)
        }
        return key(a).localeCompare(key(b)) || a.name.localeCompare(b.name)
    })
}

export function filterAtlas<T extends Row>(rows: T[], f: AtlasFilterState, today: string) {
    const matched = rows.filter((r) => matchesFilters(r, f))
    const counts = { upcoming: 0, past: 0, undated: 0, all: matched.length }
    for (const r of matched) counts[editionTiming(r, today)]++
    const visible = f.tab === 'all' ? matched : matched.filter((r) => editionTiming(r, today) === f.tab)
    return { rows: sortForTab(visible, f.tab, today), counts }
}

/** Reads filters from URL search params, ignoring anything unexpected. */
export function filtersFromParams(params: URLSearchParams): AtlasFilterState {
    const pick = <T extends string>(value: string | null, allowed: readonly T[], fallback: T) => (value && (allowed as readonly string[]).includes(value) ? value as T : fallback)
    return {
        tab: pick(params.get('tab'), ['upcoming', 'past', 'undated', 'all'] as const, DEFAULT_FILTERS.tab),
        q: (params.get('q') ?? '').slice(0, 200),
        category: params.get('category')?.slice(0, 60) || 'all',
        participation: pick(params.get('participation'), ['all', 'took_part', 'deciding', 'watching', 'passed', 'untracked'] as const, 'all'),
        year: /^\d{4}$/.test(params.get('year') ?? '') ? params.get('year')! : 'all',
        needsInfo: params.get('needsInfo') === '1',
        toReview: params.get('toReview') === '1',
    }
}

export function filtersToParams(f: AtlasFilterState) {
    const params = new URLSearchParams()
    if (f.tab !== DEFAULT_FILTERS.tab) params.set('tab', f.tab)
    if (f.q.trim()) params.set('q', f.q.trim())
    if (f.category !== 'all') params.set('category', f.category)
    if (f.participation !== 'all') params.set('participation', f.participation)
    if (f.year !== 'all') params.set('year', f.year)
    if (f.needsInfo) params.set('needsInfo', '1')
    if (f.toReview) params.set('toReview', '1')
    return params
}
