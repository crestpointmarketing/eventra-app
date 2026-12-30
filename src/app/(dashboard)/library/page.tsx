'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Library, MapPin, Search, X } from 'lucide-react'
import { useAtlasList } from '@/hooks/useAtlas'
import { useDebounce } from '@/hooks/useDebounce'
import { MissingBadge, ParticipationBadge, ReviewBadge } from '@/components/atlas/atlas-badges'
import { ExportMenu, RowCheckbox, SelectionBar, type ExportFormat } from '@/components/export-menu'
import { libraryMarkdown, librarySheets } from '@/lib/atlas/export'
import { downloadText, downloadWorkbook } from '@/lib/export-file'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { localDateKey } from '@/lib/date-only'
import {
    DEFAULT_FILTERS,
    filterAtlas,
    filtersFromParams,
    filtersToParams,
    type AtlasFilterState,
    type TimingTab,
} from '@/lib/atlas/filter'
import {
    TOOK_PART,
    categoryLabel,
    costTotals,
    editionDateLabel,
    editionLocationLabel,
    formatMoney,
} from '@/lib/atlas/types'
import type { AtlasListRow } from '@/lib/api/atlas'

const TABS: { id: TimingTab; label: string }[] = [
    { id: 'upcoming', label: 'Upcoming' },
    { id: 'past', label: 'Past' },
    { id: 'undated', label: 'Dates TBA' },
    { id: 'all', label: 'All' },
]
const PARTICIPATION_OPTIONS = [
    { value: 'all', label: 'Any participation' },
    { value: 'took_part', label: 'We took part' },
    { value: 'deciding', label: 'Deciding' },
    { value: 'watching', label: 'Watching' },
    { value: 'passed', label: 'Declined / not pursued' },
    { value: 'untracked', label: 'Not tracked' },
]
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']

function DateBlock({ row }: { row: AtlasListRow }) {
    const known = row.start_date && row.date_precision !== 'tba'
    return (
        <div className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-xl border border-border bg-muted/40 text-center">
            {known ? (
                <>
                    <span className="text-[10px] font-semibold tracking-wide text-muted-foreground">{MONTHS[Number(row.start_date!.slice(5, 7)) - 1]}</span>
                    <span className="text-lg font-semibold leading-none">{row.date_precision === 'month' ? '—' : Number(row.start_date!.slice(8, 10))}</span>
                    <span className="text-[10px] text-muted-foreground">{row.start_date!.slice(0, 4)}</span>
                </>
            ) : (
                <>
                    <span className="text-[10px] font-semibold tracking-wide text-muted-foreground">TBA</span>
                    <span className="text-sm font-semibold leading-none">{row.year}</span>
                </>
            )}
        </div>
    )
}

function AtlasRow({ row, selected, onSelect }: { row: AtlasListRow; selected: boolean; onSelect: (checked: boolean) => void }) {
    const totals = row.participation ? costTotals(row.participation.costs) : []
    const tookPart = row.participation && TOOK_PART.includes(row.participation.participation_type)
    return (
        <li className="flex gap-3">
            <RowCheckbox checked={selected} onChange={onSelect} label={`Select ${row.name}`} />
            <Link
                href={`/library/${row.id}`}
                className="flex min-w-0 flex-1 gap-4 rounded-2xl border border-border bg-card p-4 transition-colors hover:border-indigo-300 hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:hover:border-indigo-700"
            >
                <DateBlock row={row} />
                <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                        <h3 className="min-w-0 break-words font-semibold leading-snug">{row.name}</h3>
                        <div className="flex flex-wrap items-center gap-1.5">
                            <ReviewBadge count={row.toReview} />
                            <MissingBadge count={row.missing.length} />
                            <ParticipationBadge participation={row.participation} />
                        </div>
                    </div>
                    <p className="text-sm text-muted-foreground">
                        {editionDateLabel(row)}
                        {row.series?.organizer && <> · {row.series.organizer}</>}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" aria-hidden="true" />{editionLocationLabel(row)}{row.venue && row.attendance_mode !== 'online' ? ` · ${row.venue}` : ''}</span>
                        {row.series?.categories.slice(0, 3).map((c) => (
                            <span key={c} className="rounded-md bg-muted px-1.5 py-0.5">{categoryLabel(c)}</span>
                        ))}
                        {tookPart && totals.length > 0 && (
                            <span className="font-medium text-foreground">{totals.map((t) => formatMoney(t.amount, t.currency)).join(' + ')}</span>
                        )}
                    </div>
                </div>
            </Link>
        </li>
    )
}

export default function AtlasPage() {
    const router = useRouter()
    const pathname = usePathname()
    const searchParams = useSearchParams()
    const filters = useMemo(() => filtersFromParams(new URLSearchParams(searchParams.toString())), [searchParams])
    const [query, setQuery] = useState(filters.q)
    const debouncedQuery = useDebounce(query, 250)
    const { data, isLoading, isError, refetch, isFetching } = useAtlasList()
    const today = localDateKey()
    const [picked, setPicked] = useState<Set<string>>(new Set())

    const setFilters = (next: Partial<AtlasFilterState>) => {
        const params = filtersToParams({ ...filters, ...next }).toString()
        router.replace(params ? `${pathname}?${params}` : pathname, { scroll: false })
    }
    useEffect(() => {
        if (debouncedQuery !== filters.q) setFilters({ q: debouncedQuery })
    }, [debouncedQuery])

    const rows = data ?? []
    const { rows: visible, counts } = useMemo(() => filterAtlas(rows, filters, today), [rows, filters, today])
    const categories = useMemo(() => [...new Set(rows.flatMap((r) => r.series?.categories ?? []))].sort((a, b) => categoryLabel(a).localeCompare(categoryLabel(b))), [rows])
    const years = useMemo(() => [...new Set(rows.map((r) => r.year))].sort((a, b) => b - a), [rows])
    const summary = useMemo(() => ({
        series: new Set(rows.map((r) => r.series_id)).size,
        tookPart: rows.filter((r) => r.participation && TOOK_PART.includes(r.participation.participation_type)).length,
        needsInfo: rows.filter((r) => r.missing.length).length,
        toReview: rows.filter((r) => r.toReview).length,
    }), [rows])
    // Only rows still on screen count as selected: a filter never exports something hidden.
    const chosen = visible.filter((r) => picked.has(r.id))
    const exporting = chosen.length ? chosen : visible
    const what = chosen.length ? `${chosen.length} selected ${chosen.length === 1 ? 'edition' : 'editions'}` : `all ${visible.length} ${visible.length === 1 ? 'edition' : 'editions'} shown`
    const toggle = (id: string, on: boolean) => setPicked((prev) => { const next = new Set(prev); if (on) next.add(id); else next.delete(id); return next })
    const exportLibrary = async (format: ExportFormat) => {
        const name = `eventra-library-${today}`
        if (format === 'xlsx') await downloadWorkbook(librarySheets(exporting), `${name}.xlsx`)
        else downloadText(libraryMarkdown(exporting, today), `${name}.md`)
    }
    const filtered = filters.q || filters.category !== 'all' || filters.participation !== 'all' || filters.year !== 'all' || filters.needsInfo || filters.toReview

    return (
        <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-8">
            <header className="flex flex-wrap items-end justify-between gap-4">
                <div className="space-y-1">
                    <h1 className="flex items-center gap-2 text-2xl font-semibold"><Library className="h-6 w-6 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />Eventra Library</h1>
                    <p className="text-sm text-muted-foreground">
                        Everything known about each event, kept separate from whether your company takes part.
                        {data && <> {rows.length} editions of {summary.series} events · we took part in {summary.tookPart} · {summary.needsInfo} still missing required details.</>}
                    </p>
                </div>
                <ExportMenu what={what} count={exporting.length} onExport={exportLibrary} />
            </header>

            <div className="space-y-3 rounded-2xl border border-border bg-card p-4">
                <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                    <Input
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="Search by event, organizer, city or venue"
                        aria-label="Search the event atlas"
                        className="pl-9"
                        maxLength={200}
                    />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Select value={filters.participation} onValueChange={(v) => setFilters({ participation: v as AtlasFilterState['participation'] })}>
                        <SelectTrigger className="w-[200px]" aria-label="Filter by participation"><SelectValue /></SelectTrigger>
                        <SelectContent>{PARTICIPATION_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
                    </Select>
                    <Select value={filters.category} onValueChange={(v) => setFilters({ category: v })}>
                        <SelectTrigger className="w-[180px]" aria-label="Filter by category"><SelectValue /></SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">Any category</SelectItem>
                            {categories.map((c) => <SelectItem key={c} value={c}>{categoryLabel(c)}</SelectItem>)}
                        </SelectContent>
                    </Select>
                    <Select value={filters.year} onValueChange={(v) => setFilters({ year: v })}>
                        <SelectTrigger className="w-[120px]" aria-label="Filter by year"><SelectValue /></SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">Any year</SelectItem>
                            {years.map((y) => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}
                        </SelectContent>
                    </Select>
                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm">
                        <input type="checkbox" className="size-4 accent-indigo-600" checked={filters.needsInfo} onChange={(e) => setFilters({ needsInfo: e.target.checked })} />
                        Missing required details
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm">
                        <input type="checkbox" className="size-4 accent-indigo-600" checked={filters.toReview} onChange={(e) => setFilters({ toReview: e.target.checked })} />
                        Updates to review{data && summary.toReview > 0 && <span className="rounded-full bg-indigo-600 px-1.5 text-xs font-medium text-white">{summary.toReview}</span>}
                    </label>
                    {filtered && (
                        <Button variant="ghost" size="sm" onClick={() => { setQuery(''); setFilters({ ...DEFAULT_FILTERS, tab: filters.tab }) }}>
                            <X className="mr-1 h-4 w-4" />Clear filters
                        </Button>
                    )}
                </div>
            </div>

            <div role="tablist" aria-label="When" className="flex gap-1 overflow-x-auto border-b border-border">
                {TABS.map((t) => (
                    <button
                        key={t.id}
                        role="tab"
                        type="button"
                        aria-selected={filters.tab === t.id}
                        onClick={() => setFilters({ tab: t.id })}
                        className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors ${filters.tab === t.id ? 'border-indigo-600 text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
                    >
                        {t.label}{data && <span className="ml-1.5 text-xs text-muted-foreground">{counts[t.id]}</span>}
                    </button>
                ))}
            </div>

            {isLoading && (
                <ul className="space-y-3" aria-busy="true" aria-label="Loading events">
                    {Array.from({ length: 6 }, (_, i) => <li key={i} className="h-[88px] animate-pulse rounded-2xl border border-border bg-muted/40" />)}
                </ul>
            )}
            {isError && (
                <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
                    The event atlas could not be loaded.{' '}
                    <button type="button" className="font-medium underline" onClick={() => refetch()} disabled={isFetching}>Try again</button>
                </div>
            )}
            {data && visible.length === 0 && (
                <div className="rounded-2xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
                    {filtered ? 'No events match these filters.' : filters.tab === 'upcoming' ? 'No upcoming events in the atlas yet.' : 'Nothing here yet.'}
                </div>
            )}
            {data && visible.length > 0 && (
                <>
                    <SelectionBar selected={chosen.length} shown={visible.length} onAll={() => setPicked(new Set(visible.map((r) => r.id)))} onClear={() => setPicked(new Set())} />
                    <ul className="space-y-3">
                        {visible.map((row) => <AtlasRow key={row.id} row={row} selected={picked.has(row.id)} onSelect={(on) => toggle(row.id, on)} />)}
                    </ul>
                </>
            )}
        </div>
    )
}
