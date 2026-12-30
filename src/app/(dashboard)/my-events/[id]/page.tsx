'use client'

import { use, useMemo } from 'react'
import Link from 'next/link'
import { ArrowLeft, ExternalLink, FileUp, Globe, User } from 'lucide-react'
import { useHistorySeries } from '@/hooks/useMyEvents'
import { useIsAdmin } from '@/hooks/useIsAdmin'
import { Button } from '@/components/ui/button'
import { ParticipationBadge } from '@/components/atlas/atlas-badges'
import { DemoBadge, EditionHistory, Rating } from '@/components/my-events/edition-history'
import { ExportMenu, type ExportFormat } from '@/components/export-menu'
import { historyMarkdown, historySheets } from '@/lib/my-events/export'
import { downloadText, downloadWorkbook } from '@/lib/export-file'
import { slug } from '@/lib/export-tables'
import { localDateKey } from '@/lib/date-only'
import { categoryLabel, editionDateLabel, editionLocationLabel, safeHttpUrl } from '@/lib/atlas/types'
import { formatMinor } from '@/lib/trips/plan'
import { GO_AGAIN_LABELS, editionSummary, moneyLabel, newestFirst, seriesSummary } from '@/lib/my-events/history'

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div className="rounded-2xl border border-border bg-card p-4">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-1 text-lg font-semibold">{children}</dd>
        </div>
    )
}
const unknown = <span className="text-base font-normal text-muted-foreground">Unknown</span>

export default function MyEventHistoryPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = use(params)
    const { data: series, isLoading, isError, refetch, isFetching } = useHistorySeries(id)
    const today = localDateKey()
    const { data: isAdmin } = useIsAdmin()
    const editions = useMemo(() => newestFirst(series?.editions ?? []), [series])
    const summary = useMemo(() => (series ? seriesSummary(series, today) : null), [series, today])

    const back = <Link href="/my-events" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" />My Events</Link>

    if (isLoading) {
        return (
            <div className="mx-auto max-w-6xl space-y-4 px-4 py-6 sm:px-8" aria-busy="true" aria-label="Loading event history">
                <div className="h-8 w-1/2 animate-pulse rounded-lg bg-muted/60" />
                <div className="h-24 animate-pulse rounded-2xl bg-muted/40" />
                <div className="h-72 animate-pulse rounded-2xl bg-muted/40" />
            </div>
        )
    }
    if (isError) {
        return (
            <div className="mx-auto max-w-6xl space-y-4 px-4 py-6 sm:px-8">
                {back}
                <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
                    This event could not be loaded.{' '}
                    <button type="button" className="font-medium underline" onClick={() => refetch()} disabled={isFetching}>Try again</button>
                </div>
            </div>
        )
    }
    if (!series || !summary) {
        return (
            <div className="mx-auto max-w-6xl space-y-4 px-4 py-6 sm:px-8">
                {back}
                <p className="text-sm">This event is not in the library. It may have been removed, or the link is wrong.</p>
            </div>
        )
    }

    const site = safeHttpUrl(series.website_url)
    const total = moneyLabel(summary.total)
    const lastReview = editions.map((e) => ({ edition: e, review: e.participation?.review ?? null })).find((r) => r.review && (r.review.go_again || r.review.to_improve || r.review.summary))
    const deciding = summary.next && summary.next.id !== lastReview?.edition.id ? summary.next : null
    const exportHistory = async (format: ExportFormat, includeDemo: boolean) => {
        const name = `eventra-${slug(series.name)}-history-${today}`
        if (format === 'xlsx') await downloadWorkbook(historySheets([series], { includeDemo }), `${name}.xlsx`)
        else downloadText(historyMarkdown([series], { includeDemo }, today), `${name}.md`)
    }

    return (
        <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-8">
            {back}

            <header className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <h1 className="flex min-w-0 flex-wrap items-center gap-2 break-words text-2xl font-semibold sm:text-3xl">{series.name}{summary.hasDemo && <DemoBadge />}</h1>
                    <div className="flex flex-wrap items-center gap-2">
                        {isAdmin && <Button asChild variant="outline"><Link href={`/my-events/import?event=${series.id}`}><FileUp className="mr-1.5 h-4 w-4" aria-hidden="true" />Import documents</Link></Button>}
                        <ExportMenu what={`${series.name}, all years`} count={editions.length} demoAvailable={summary.hasDemo} onExport={exportHistory} />
                    </div>
                </div>
                <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground">
                    {series.organizer && <span className="inline-flex items-center gap-1.5"><User className="h-4 w-4" aria-hidden="true" />{series.organizer}</span>}
                    {site && <a href={site} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-indigo-700 hover:underline dark:text-indigo-300"><Globe className="h-4 w-4" aria-hidden="true" />Official site<ExternalLink className="h-3 w-3" /></a>}
                    {series.categories.slice(0, 4).map((c) => <span key={c} className="rounded-md bg-muted px-1.5 py-0.5 text-xs">{categoryLabel(c)}</span>)}
                </div>
                {series.description && <p className="max-w-3xl text-sm leading-relaxed">{series.description}</p>}
                <p className="text-xs text-muted-foreground">Event facts come from the Eventra Library and are the same for every company. Everything below is your company&apos;s own record.</p>
            </header>

            {summary.hasDemo && (
                <p className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">
                    Entries marked <DemoBadge /> are placeholders, so the totals here are not real yet. Edit a demo entry to replace it with the real one, or remove it.
                </p>
            )}

            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Stat label="Years taken part">{summary.years.length ? <>{summary.years.length} <span className="text-sm font-normal text-muted-foreground">({[...summary.years].reverse().join(', ')})</span></> : <span className="text-base font-normal text-muted-foreground">None</span>}</Stat>
                <Stat label="Total recorded">{total ?? unknown}{total && summary.unknownAmounts > 0 && <span className="block text-xs font-normal text-amber-700 dark:text-amber-300">{summary.unknownAmounts} {summary.unknownAmounts === 1 ? 'stay' : 'stays'} without an amount</span>}</Stat>
                <Stat label="People sent, all years">{summary.years.length ? summary.people : unknown}</Stat>
                <Stat label="Average rating"><span className="text-base"><Rating value={summary.averageRating} /></span></Stat>
            </dl>

            {lastReview?.review && (
                <section aria-labelledby="last-review" className="space-y-2 rounded-2xl border border-indigo-200 bg-indigo-50/60 p-5 dark:border-indigo-900 dark:bg-indigo-950/40">
                    <h2 id="last-review" className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                        What you said after {lastReview.edition.year}{lastReview.review.is_demo && <DemoBadge />}
                    </h2>
                    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                        <Rating value={lastReview.review.rating} />
                        {lastReview.review.go_again && <span className="font-medium">{GO_AGAIN_LABELS[lastReview.review.go_again]}</span>}
                    </p>
                    {lastReview.review.summary && <p className="whitespace-pre-line text-sm">{lastReview.review.summary}</p>}
                    {lastReview.review.to_improve && <p className="whitespace-pre-line text-sm"><span className="text-muted-foreground">Next time: </span>{lastReview.review.to_improve}</p>}
                    {deciding && (
                        <p className="flex flex-wrap items-center gap-2 border-t border-indigo-200 pt-2 text-sm dark:border-indigo-900">
                            <span>Next: {deciding.name}, {editionDateLabel(deciding)} · {editionLocationLabel(deciding)}</span>
                            <ParticipationBadge participation={deciding.participation} />
                        </p>
                    )}
                </section>
            )}

            <section aria-labelledby="by-year" className="space-y-3">
                <h2 id="by-year" className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Year by year</h2>
                <div className="overflow-x-auto rounded-2xl border border-border bg-card">
                    <table className="w-full min-w-[720px] text-sm">
                        <thead>
                            <tr className="border-b border-border text-left text-xs text-muted-foreground">
                                <th scope="col" className="px-4 py-2.5 font-medium">Year</th>
                                <th scope="col" className="px-4 py-2.5 font-medium">When and where</th>
                                <th scope="col" className="px-4 py-2.5 font-medium">We</th>
                                <th scope="col" className="px-4 py-2.5 text-right font-medium">People</th>
                                <th scope="col" className="px-4 py-2.5 text-right font-medium">Total recorded</th>
                                <th scope="col" className="px-4 py-2.5 text-right font-medium">Leads</th>
                                <th scope="col" className="px-4 py-2.5 text-right font-medium">Cost per lead</th>
                                <th scope="col" className="px-4 py-2.5 font-medium">Rating</th>
                            </tr>
                        </thead>
                        <tbody>
                            {editions.map((e) => {
                                const s = editionSummary(e)
                                const rowTotal = moneyLabel(s.total)
                                const dash = <span className="text-muted-foreground">—</span>
                                return (
                                    <tr key={e.id} className="border-b border-border/60 last:border-0">
                                        <th scope="row" className="px-4 py-2.5 text-left font-semibold tabular-nums"><a href={`#year-${e.id}`} className="hover:underline">{e.year}</a>{s.hasDemo && <DemoBadge className="ml-1.5" />}</th>
                                        <td className="px-4 py-2.5 text-muted-foreground">{editionDateLabel(e)} · {editionLocationLabel(e)}</td>
                                        <td className="px-4 py-2.5"><ParticipationBadge participation={e.participation} /></td>
                                        <td className="px-4 py-2.5 text-right tabular-nums">{s.tookPart ? s.people : dash}</td>
                                        <td className="px-4 py-2.5 text-right tabular-nums">{rowTotal ? <>{rowTotal}{s.unknownAmounts > 0 && <span className="text-xs text-amber-700 dark:text-amber-300"> + unknown</span>}</> : s.tookPart ? <span className="text-muted-foreground">Unknown</span> : dash}</td>
                                        <td className="px-4 py-2.5 text-right tabular-nums">{s.leads ?? (s.tookPart ? <span className="text-muted-foreground">Unknown</span> : dash)}</td>
                                        <td className="px-4 py-2.5 text-right tabular-nums">{s.costPerLead ? formatMinor(s.costPerLead.minor, s.costPerLead.currency) : dash}</td>
                                        <td className="px-4 py-2.5">{s.rating !== null ? <Rating value={s.rating} /> : dash}</td>
                                    </tr>
                                )
                            })}
                        </tbody>
                    </table>
                </div>
            </section>

            <div className="space-y-4">
                {editions.map((e) => <EditionHistory key={e.id} edition={e} today={today} seriesId={series.id} />)}
            </div>
        </div>
    )
}
