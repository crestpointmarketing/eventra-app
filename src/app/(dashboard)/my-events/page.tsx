'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { CalendarRange, Search, Upload } from 'lucide-react'
import { useHistoryList } from '@/hooks/useMyEvents'
import { useIsAdmin } from '@/hooks/useIsAdmin'
import { ParticipationBadge } from '@/components/atlas/atlas-badges'
import { DemoBadge, Rating } from '@/components/my-events/edition-history'
import { ExportMenu, RowCheckbox, SelectionBar, type ExportFormat } from '@/components/export-menu'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { localDateKey } from '@/lib/date-only'
import { editionDateLabel, editionLocationLabel } from '@/lib/atlas/types'
import { moneyLabel, seriesSummary, type HistorySeries, type SeriesSummary } from '@/lib/my-events/history'
import { hasDemo, historyMarkdown, historySheets } from '@/lib/my-events/export'
import { downloadText, downloadWorkbook } from '@/lib/export-file'

type Scope = 'took_part' | 'tracked'
const SCOPES: { value: Scope; label: string }[] = [
    { value: 'took_part', label: 'Events we took part in' },
    { value: 'tracked', label: 'Everything we track' },
]

function Row({ series, summary, selected, onSelect }: { series: HistorySeries; summary: SeriesSummary; selected: boolean; onSelect: (checked: boolean) => void }) {
    const total = moneyLabel(summary.total)
    return (
        <li className="flex gap-3">
            <RowCheckbox checked={selected} onChange={onSelect} label={`Select ${series.name}`} />
            <Link
                href={`/my-events/${series.id}`}
                className="block min-w-0 flex-1 rounded-2xl border border-border bg-card p-4 transition-colors hover:border-indigo-300 hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:hover:border-indigo-700"
            >
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                    <div className="min-w-0 space-y-1">
                        <h3 className="flex flex-wrap items-center gap-2 break-words font-semibold leading-snug">{series.name}{summary.hasDemo && <DemoBadge />}</h3>
                        {series.organizer && <p className="text-sm text-muted-foreground">{series.organizer}</p>}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                        {summary.years.length === 0
                            ? <span className="rounded-md border border-dashed border-border px-2 py-0.5 text-xs text-muted-foreground">Never taken part</span>
                            : summary.years.map((y) => <span key={y} className="rounded-md bg-green-50 px-2 py-0.5 text-xs font-medium tabular-nums text-green-800 dark:bg-green-950 dark:text-green-200">{y}</span>)}
                    </div>
                </div>
                <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
                    <div><dt className="text-xs text-muted-foreground">Total recorded</dt><dd className="tabular-nums">{total ?? <span className="text-muted-foreground">Unknown</span>}{total && summary.unknownAmounts > 0 && <span className="text-xs text-amber-700 dark:text-amber-300"> + unknown</span>}</dd></div>
                    <div><dt className="text-xs text-muted-foreground">People sent</dt><dd className="tabular-nums">{summary.years.length ? summary.people : <span className="text-muted-foreground">—</span>}</dd></div>
                    <div><dt className="text-xs text-muted-foreground">Average rating</dt><dd><Rating value={summary.averageRating} /></dd></div>
                    <div>
                        <dt className="text-xs text-muted-foreground">Next edition</dt>
                        <dd>
                            {summary.next
                                ? <span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span>{editionDateLabel(summary.next)} · {editionLocationLabel(summary.next)}</span><ParticipationBadge participation={summary.next.participation} /></span>
                                : <span className="text-muted-foreground">Not announced</span>}
                        </dd>
                    </div>
                </dl>
            </Link>
        </li>
    )
}

export default function MyEventsHistoryPage() {
    const { data, isLoading, isError, refetch, isFetching } = useHistoryList()
    const admin = useIsAdmin()
    const [query, setQuery] = useState('')
    const [scope, setScope] = useState<Scope>('took_part')
    const [year, setYear] = useState('all')
    const [picked, setPicked] = useState<Set<string>>(new Set())
    const today = localDateKey()

    // A year filter narrows each event to that year, so the list, its totals and the export all agree.
    const rows = useMemo(() => (data ?? [])
        .map((series) => (year === 'all' ? series : { ...series, editions: series.editions.filter((e) => String(e.year) === year) }))
        .filter((series) => series.editions.length > 0)
        .map((series) => ({ series, summary: seriesSummary(series, today) })), [data, today, year])
    const years = useMemo(() => [...new Set((data ?? []).flatMap((s) => s.editions.filter((e) => e.participation).map((e) => e.year)))].sort((a, b) => b - a), [data])
    const visible = useMemo(() => {
        const q = query.trim().toLowerCase()
        return rows
            .filter((r) => (scope === 'took_part' ? r.summary.years.length > 0 : r.summary.tracked))
            .filter((r) => !q || r.series.name.toLowerCase().includes(q) || (r.series.organizer ?? '').toLowerCase().includes(q))
            // Events with an edition coming up first (soonest first), then by the most recent year we went.
            .sort((a, b) => {
                const an = a.summary.next?.start_date ?? '9999', bn = b.summary.next?.start_date ?? '9999'
                if (an !== bn) return an.localeCompare(bn)
                return (b.summary.years[0] ?? 0) - (a.summary.years[0] ?? 0) || a.series.name.localeCompare(b.series.name)
            })
    }, [rows, query, scope])
    const tookPart = rows.filter((r) => r.summary.years.length > 0).length
    const anyDemo = visible.some((r) => r.summary.hasDemo)
    // Only rows still on screen count as selected: a filter never exports something hidden.
    const chosen = visible.filter((r) => picked.has(r.series.id))
    const exporting = (chosen.length ? chosen : visible).map((r) => r.series)
    const what = chosen.length ? `${chosen.length} selected ${chosen.length === 1 ? 'event' : 'events'}` : `all ${visible.length} ${visible.length === 1 ? 'event' : 'events'} shown`
    const toggle = (id: string, on: boolean) => setPicked((prev) => { const next = new Set(prev); if (on) next.add(id); else next.delete(id); return next })
    const exportHistory = async (format: ExportFormat, includeDemo: boolean) => {
        const name = `eventra-my-events-${year === 'all' ? '' : `${year}-`}${today}`
        if (format === 'xlsx') await downloadWorkbook(historySheets(exporting, { includeDemo }), `${name}.xlsx`)
        else downloadText(historyMarkdown(exporting, { includeDemo }, today), `${name}.md`)
    }

    return (
        <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-8">
            <header className="space-y-3">
                <div className="space-y-1">
                    <h1 className="flex items-center gap-2 text-2xl font-semibold"><CalendarRange className="h-6 w-6 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />My Events</h1>
                    <p className="text-sm text-muted-foreground">
                        Your company&apos;s history with each event, year by year: whether you went, what it cost, who went, where they stayed and what you learned.
                        {data && <> You have taken part in {tookPart} {tookPart === 1 ? 'event' : 'events'}.</>}
                    </p>
                </div>
                <nav aria-label="My Events views" className="flex gap-1 border-b border-border">
                    <span aria-current="page" className="border-b-2 border-indigo-600 px-3 py-2 text-sm font-medium">History by event</span>
                    <Link href="/discover?view=portfolio" className="border-b-2 border-transparent px-3 py-2 text-sm font-medium text-muted-foreground hover:text-foreground">Portfolio</Link>
                </nav>
            </header>

            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card p-4">
                <div className="relative min-w-[220px] flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                    <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by event or organizer" aria-label="Search your events" className="pl-9" maxLength={200} />
                </div>
                <Select value={scope} onValueChange={(v) => setScope(v as Scope)}>
                    <SelectTrigger className="w-[230px]" aria-label="Which events to show"><SelectValue /></SelectTrigger>
                    <SelectContent>{SCOPES.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent>
                </Select>
                <Select value={year} onValueChange={setYear}>
                    <SelectTrigger className="w-[130px]" aria-label="Filter by year"><SelectValue /></SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all">Any year</SelectItem>
                        {years.map((y) => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}
                    </SelectContent>
                </Select>
                <ExportMenu what={what} count={exporting.length} demoAvailable={hasDemo(exporting)} onExport={exportHistory} />
                {admin.data && <Button asChild variant="outline"><Link href="/my-events/import"><Upload className="mr-2 h-4 w-4" aria-hidden="true" />Import history</Link></Button>}
            </div>

            {anyDemo && (
                <p className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">
                    Rows marked <DemoBadge /> include placeholder people, stays, reviews or costs, so totals on this page are not real yet. Editing a demo entry turns it into a real record.
                </p>
            )}

            {isLoading && (
                <ul className="space-y-3" aria-busy="true" aria-label="Loading your events">
                    {Array.from({ length: 5 }, (_, i) => <li key={i} className="h-[116px] animate-pulse rounded-2xl border border-border bg-muted/40" />)}
                </ul>
            )}
            {isError && (
                <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
                    Your event history could not be loaded.{' '}
                    <button type="button" className="font-medium underline" onClick={() => refetch()} disabled={isFetching}>Try again</button>
                </div>
            )}
            {data && visible.length === 0 && (
                <div className="rounded-2xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
                    {query || year !== 'all' ? 'No events match these filters.' : scope === 'took_part'
                        ? <>No events marked as attended, exhibited, sponsored or spoken at yet. Set how you take part on an event in the <Link href="/library" className="font-medium text-indigo-700 hover:underline dark:text-indigo-300">Eventra Library</Link>.</>
                        : 'Nothing tracked yet.'}
                </div>
            )}
            {data && visible.length > 0 && (
                <>
                    <SelectionBar selected={chosen.length} shown={visible.length} onAll={() => setPicked(new Set(visible.map((r) => r.series.id)))} onClear={() => setPicked(new Set())} />
                    <ul className="space-y-3">
                        {visible.map((r) => <Row key={r.series.id} series={r.series} summary={r.summary} selected={picked.has(r.series.id)} onSelect={(on) => toggle(r.series.id, on)} />)}
                    </ul>
                </>
            )}
        </div>
    )
}
