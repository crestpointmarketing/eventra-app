'use client'

import { use, useMemo, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, ArrowLeft, CalendarDays, ExternalLink, Globe, MapPin, Pencil, Plane, User } from 'lucide-react'
import { useAtlasEdition } from '@/hooks/useAtlas'
import { MissingBadge, ParticipationBadge, StatusBadge } from '@/components/atlas/atlas-badges'
import { ParticipationPanel } from '@/components/atlas/participation-panel'
import { EditionEditDialog } from '@/components/atlas/edition-edit-dialog'
import { DocumentsSection } from '@/components/atlas/documents-section'
import { ChangesReview, SiteStatus } from '@/components/atlas/site-sync'
import { OfficialHotels } from '@/components/trips/official-hotels'
import { Button } from '@/components/ui/button'
import { formatDateOnly, localDateKey } from '@/lib/date-only'
import {
    FORMAT_LABELS,
    FREQUENCY_LABELS,
    MODE_LABELS,
    REQUIRED_FIELD_LABELS,
    categoryLabel,
    daysUntil,
    editionDateLabel,
    editionLocationLabel,
    formatMoney,
    safeHttpUrl,
} from '@/lib/atlas/types'

const DEADLINE_LABELS: Record<string, string> = {
    booth_application: 'Booth application', sponsorship: 'Sponsorship', cfp: 'Call for speakers', early_bird: 'Early-bird pricing',
    hotel_block: 'Hotel room block', exhibitor_listing: 'Exhibitor listing', utilities_order: 'Power / internet order',
    warehouse_receiving: 'Advance warehouse', venue_shipping: 'Direct-to-venue shipping', move_in: 'Move-in', move_out: 'Move-out', other: 'Deadline',
}
const PACKAGE_TYPES: Record<string, string> = { booth: 'Booth', sponsorship: 'Sponsorship', speaking: 'Speaking', naming: 'Naming rights', other: 'Other' }
const CONTACT_ROLES: Record<string, string> = { sales: 'Sales', sponsorship: 'Sponsorship', exhibits: 'Exhibitor services', finance: 'Finance', media: 'Media', other: 'Other' }
const SOURCE_TYPES: Record<string, string> = {
    official_site: 'Official website', prospectus: 'Prospectus', exhibitor_manual: 'Exhibitor manual', organizer_email: 'Organizer email',
    listing_site: 'Listing site', manual: 'Manual entry', upload_other: 'Uploaded file',
}
const FIELD_LABELS: Record<string, string> = { ...REQUIRED_FIELD_LABELS, dates: 'Dates', date_precision: 'Date precision', city: 'City', country: 'Country', venue_address: 'Venue address', edition_url: 'Edition page', expo_hours: 'Expo hours', timezone: 'Time zone',
    expected_attendees: 'Expected attendees', actual_attendees: 'Actual attendees', exhibitor_count: 'Exhibitors', speaker_count: 'Speakers', track_count: 'Tracks',
    job_levels: 'Job levels', industries: 'Industries', company_sizes: 'Company sizes', regions: 'Regions',
    service_contractors: 'Service contractors', shipping_notes: 'Shipping', warehouse_address: 'Advance warehouse', venue_shipping_address: 'Direct-to-venue address',
    booth_inclusions: 'Booth includes', lead_capture_method: 'Lead capture', hotel_notes: 'Hotel', travel_notes: 'Travel', venue_rules: 'Venue rules' }

function Section({ id, title, count, children, action }: { id: string; title: string; count?: number; children: React.ReactNode; action?: React.ReactNode }) {
    return (
        <section aria-labelledby={id} className="space-y-3 rounded-2xl border border-border bg-card p-5">
            <div className="flex items-center justify-between gap-3">
                <h2 id={id} className="text-base font-semibold">{title}{count !== undefined && <span className="ml-2 text-sm font-normal text-muted-foreground">{count}</span>}</h2>
                {action}
            </div>
            {children}
        </section>
    )
}

/** Where a listed item came from: its words, page and source, shown small under the item. */
function ItemSource({ item }: { item: { quote?: string | null; page?: number | null; source?: { title?: string | null; url?: string | null; source_type?: string } | null } }) {
    if (!item.quote && !item.source) return null
    const href = safeHttpUrl(item.source?.url)
    const label = item.source ? (item.source.title || SOURCE_TYPES[item.source.source_type ?? ''] || 'Source') : 'Manual entry'
    return (
        <p className="text-xs text-muted-foreground">
            {item.quote && <q className="italic">{item.quote}</q>}
            {item.quote && ' — '}
            {href ? <a href={href} target="_blank" rel="noopener noreferrer" className="hover:underline">{label}</a> : label}
            {item.page ? `, p. ${item.page}` : ''}
        </p>
    )
}

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
    return (
        <div>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="text-sm">{value ?? <span className="text-muted-foreground">Unknown</span>}</dd>
        </div>
    )
}

const yesNo = (v: boolean | null) => (v === null ? null : v ? 'Yes' : 'No')
function displayValue(value: unknown): string {
    if (value === null || value === undefined) return 'Cleared'
    if (typeof value === 'string') return value
    if (typeof value === 'boolean') return value ? 'Yes' : 'No'
    if (typeof value === 'object' && value && 'start' in value) {
        const v = value as { start?: string; end?: string }
        return [v.start, v.end].filter(Boolean).join(' to ')
    }
    if (typeof value === 'number') return value.toLocaleString('en-US')
    if (Array.isArray(value)) return value.map(String).join(', ')
    // Audience shares: largest first, as percentages.
    if (typeof value === 'object' && value) {
        return Object.entries(value as Record<string, unknown>)
            .sort(([, a], [, b]) => (typeof b === 'number' ? b : 0) - (typeof a === 'number' ? a : 0))
            .map(([k, v]) => `${k}: ${typeof v === 'number' ? `${v}%` : String(v)}`).join(' · ')
    }
    return String(value)
}
function breakdown(value: unknown) {
    if (!value || typeof value !== 'object') return []
    return Object.entries(value as Record<string, unknown>)
        .sort(([, a], [, b]) => (typeof b === 'number' ? b : 0) - (typeof a === 'number' ? a : 0))
        .map(([k, v]) => `${k}: ${typeof v === 'number' ? `${v}%` : String(v)}`)
}

export default function AtlasEditionPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = use(params)
    const { data, isLoading, isError, refetch, isFetching } = useAtlasEdition(id)
    const [editing, setEditing] = useState(false)
    const today = localDateKey()

    const facts = useMemo(() => {
        const groups = new Map<string, any[]>()
        for (const f of data?.facts ?? []) groups.set(f.field_key, [...(groups.get(f.field_key) ?? []), f])
        return [...groups.entries()].map(([field, list]) => ({ field, list: list.sort((a, b) => Number(b.is_current) - Number(a.is_current)) }))
    }, [data?.facts])

    const sourceMap = useMemo(() => new Map((data?.facts ?? []).filter((f) => f.source).map((f) => [f.source.id as string, { url: f.source.url ?? null, title: f.source.title ?? null }])), [data?.facts])

    if (isLoading) {
        return <div className="mx-auto max-w-6xl space-y-4 px-4 py-6 sm:px-8" aria-busy="true">{[120, 80, 240].map((h) => <div key={h} style={{ height: h }} className="animate-pulse rounded-2xl border border-border bg-muted/40" />)}</div>
    }
    if (isError) {
        return (
            <div className="mx-auto max-w-6xl px-4 py-6 sm:px-8">
                <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
                    This event could not be loaded. <button type="button" className="font-medium underline" onClick={() => refetch()} disabled={isFetching}>Try again</button>
                </div>
            </div>
        )
    }
    if (!data) {
        return (
            <div className="mx-auto max-w-6xl space-y-4 px-4 py-6 sm:px-8">
                <p className="text-sm">This event is not in the atlas. It may have been removed, or the link is wrong.</p>
                <Link href="/library" className="text-sm font-medium text-indigo-700 hover:underline dark:text-indigo-300">Back to the Eventra Library</Link>
            </div>
        )
    }

    const { edition, series, participation } = data
    const official = safeHttpUrl(edition.edition_url) ?? safeHttpUrl(series.website_url)
    const seriesSite = safeHttpUrl(series.website_url)
    const audience = data.audience
    const stats = audience ? [
        ['Expected attendees', audience.expected_attendees], ['Actual attendees', audience.actual_attendees], ['Exhibitors', audience.exhibitor_count],
        ['Speakers', audience.speaker_count], ['Tracks', audience.track_count],
    ].filter(([, v]) => v !== null && v !== undefined) as [string, number][] : []
    const audienceBreakdowns = audience ? ([['Job level', audience.job_levels], ['Industry', audience.industries], ['Company size', audience.company_sizes], ['Region', audience.regions]] as [string, unknown][]).filter(([, v]) => breakdown(v).length) : []
    const logistics = data.logistics
    const logisticsRows = logistics ? ([
        ['Service contractors', logistics.service_contractors?.join(', ')], ['Booth includes', logistics.booth_inclusions], ['Lead capture', logistics.lead_capture_method],
        ['Shipping', logistics.shipping_notes], ['Advance warehouse', logistics.warehouse_address], ['Direct to venue', logistics.venue_shipping_address],
        ['Hotel', logistics.hotel_notes], ['Travel', logistics.travel_notes], ['Venue rules', logistics.venue_rules],
    ] as [string, string | null][]).filter(([, v]) => v) : []

    const optional: { key: string; title: string; filled: boolean; node: React.ReactNode }[] = [
        {
            key: 'audience', title: 'Audience', filled: stats.length + audienceBreakdowns.length > 0,
            node: (
                <Section id="audience" title="Audience">
                    {stats.length > 0 && <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">{stats.map(([l, v]) => <Fact key={l} label={l} value={Number(v).toLocaleString('en-US')} />)}</dl>}
                    {audienceBreakdowns.map(([label, value]) => <p key={label} className="text-sm"><span className="text-muted-foreground">{label}: </span>{breakdown(value).join(' · ')}</p>)}
                </Section>
            ),
        },
        {
            key: 'packages', title: 'Sponsor & exhibit packages', filled: data.packages.length > 0,
            node: (
                <Section id="packages" title="Sponsor & exhibit packages" count={data.packages.length}>
                    <ul className="divide-y divide-border">
                        {data.packages.map((p) => (
                            <li key={p.id} className="space-y-1 py-3 first:pt-0">
                                <div className="flex flex-wrap items-baseline justify-between gap-2">
                                    <p className="font-medium">{p.name} <span className="text-xs font-normal text-muted-foreground">{PACKAGE_TYPES[p.package_type]}{p.booth_size ? ` · ${p.booth_size}` : ''}</span></p>
                                    <p className="text-sm font-semibold tabular-nums">{p.price !== null ? formatMoney(Number(p.price), p.currency) : <span className="font-normal text-muted-foreground">Price on request</span>}</p>
                                </div>
                                {(p.sold_out || p.remaining !== null || p.early_price !== null) && (
                                    <p className="text-xs text-muted-foreground">
                                        {[p.sold_out && 'Sold out', p.remaining !== null && `${p.remaining}${p.quantity !== null ? ` of ${p.quantity}` : ''} left`, p.early_price !== null && `Early price ${formatMoney(Number(p.early_price), p.currency)}${p.early_deadline ? ` until ${formatDateOnly(p.early_deadline)}` : ''}`].filter(Boolean).join(' · ')}
                                    </p>
                                )}
                                {p.benefits?.length > 0 && <ul className="list-disc space-y-0.5 pl-5 text-sm text-muted-foreground">{p.benefits.map((b: string) => <li key={b}>{b}</li>)}</ul>}
                                <ItemSource item={p} />
                            </li>
                        ))}
                    </ul>
                </Section>
            ),
        },
        {
            key: 'deadlines', title: 'Key dates', filled: data.deadlines.length > 0,
            node: (
                <Section id="deadlines" title="Key dates" count={data.deadlines.length}>
                    <ul className="space-y-2">
                        {data.deadlines.map((d) => {
                            const days = daysUntil(d.due_date, today)
                            return (
                                <li key={d.id} className="flex items-start justify-between gap-3 text-sm">
                                    <div><p>{d.label || DEADLINE_LABELS[d.deadline_type]}</p>{d.label && <p className="text-xs text-muted-foreground">{DEADLINE_LABELS[d.deadline_type]}</p>}{d.notes && <p className="text-xs text-muted-foreground">{d.notes}</p>}<ItemSource item={d} /></div>
                                    <div className="shrink-0 text-right">
                                        <p className="tabular-nums">{formatDateOnly(d.due_date)}</p>
                                        <p className={`text-xs ${days < 0 ? 'text-muted-foreground' : days <= 14 ? 'font-medium text-red-600' : 'text-muted-foreground'}`}>{days < 0 ? 'Passed' : days === 0 ? 'Today' : `In ${days} day${days === 1 ? '' : 's'}`}</p>
                                    </div>
                                </li>
                            )
                        })}
                    </ul>
                </Section>
            ),
        },
        {
            key: 'tickets', title: 'Tickets', filled: data.tickets.length > 0,
            node: (
                <Section id="tickets" title="Tickets" count={data.tickets.length}>
                    <ul className="divide-y divide-border text-sm">{data.tickets.map((t) => <li key={t.id} className="flex justify-between gap-3 py-2"><span>{t.name}{t.includes && <span className="block text-xs text-muted-foreground">{t.includes}</span>}<ItemSource item={t} /></span><span className="tabular-nums">{t.price !== null ? formatMoney(Number(t.price), t.currency) : 'Price unknown'}</span></li>)}</ul>
                </Section>
            ),
        },
        {
            key: 'exhibitors', title: 'Exhibitors & sponsors', filled: data.exhibitors.length > 0,
            node: (
                <Section id="exhibitors" title="Exhibitors & sponsors" count={data.exhibitors.length}>
                    <ul className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">{data.exhibitors.map((x) => <li key={x.id}>{x.company_name}<span className="text-xs text-muted-foreground">{[x.is_sponsor && (x.tier || 'Sponsor'), x.booth_number && `Booth ${x.booth_number}`].filter(Boolean).map((s) => ` · ${s}`).join('')}</span></li>)}</ul>
                </Section>
            ),
        },
        {
            key: 'speakers', title: 'Speakers', filled: data.speakers.length > 0,
            node: (
                <Section id="speakers" title="Speakers" count={data.speakers.length}>
                    <ul className="grid gap-2 text-sm sm:grid-cols-2">{data.speakers.map((sp) => <li key={sp.id}><span className="font-medium">{sp.name}</span>{sp.is_keynote && <span className="ml-1 text-xs text-indigo-700 dark:text-indigo-300">Keynote</span>}<span className="block text-xs text-muted-foreground">{[sp.title, sp.company].filter(Boolean).join(', ')}{sp.talk_title ? ` — ${sp.talk_title}` : ''}</span></li>)}</ul>
                </Section>
            ),
        },
        {
            key: 'sessions', title: 'Agenda', filled: data.sessions.length > 0,
            node: (
                <Section id="sessions" title="Agenda" count={data.sessions.length}>
                    <ul className="space-y-1.5 text-sm">{data.sessions.map((se) => <li key={se.id}><span className="tabular-nums text-muted-foreground">{new Date(se.starts_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span> · {se.title}{se.track && <span className="text-xs text-muted-foreground"> · {se.track}</span>}</li>)}</ul>
                </Section>
            ),
        },
        {
            key: 'logistics', title: 'Venue & logistics', filled: logisticsRows.length > 0 || !!edition.expo_hours,
            node: (
                <Section id="logistics" title="Venue & logistics">
                    <dl className="grid gap-3 sm:grid-cols-2">
                        {edition.expo_hours && <Fact label="Expo hours" value={edition.expo_hours} />}
                        {logisticsRows.map(([l, v]) => <Fact key={l} label={l} value={<span className="whitespace-pre-line">{v}</span>} />)}
                    </dl>
                </Section>
            ),
        },
        {
            key: 'news', title: 'News', filled: data.news.length > 0,
            node: (
                <Section id="news" title="News" count={data.news.length}>
                    <ul className="space-y-2 text-sm">{data.news.map((n) => { const href = safeHttpUrl(n.url); return <li key={n.id}>{href ? <a href={href} target="_blank" rel="noopener noreferrer" className="hover:underline">{n.title}</a> : n.title}{n.published_at && <span className="text-xs text-muted-foreground"> · {formatDateOnly(n.published_at)}</span>}</li> })}</ul>
                </Section>
            ),
        },
    ]
    const empty = optional.filter((o) => !o.filled)

    return (
        <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-8">
            <Link href="/library" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" />Eventra Library</Link>

            <header className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-2">
                        <div className="flex flex-wrap items-center gap-2"><StatusBadge status={edition.status} /><MissingBadge count={data.missing.length} /></div>
                        <h1 className="break-words text-2xl font-semibold sm:text-3xl">{edition.name}</h1>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        {(edition.date_precision !== 'exact' || (edition.end_date ?? edition.start_date ?? '9999') >= localDateKey()) && edition.attendance_mode !== 'online' && (
                            <Button asChild><Link href={`/trips/new?edition=${edition.id}`}><Plane className="mr-1.5 h-4 w-4" />Plan a trip</Link></Button>
                        )}
                        <Button variant="outline" onClick={() => setEditing(true)}><Pencil className="mr-1.5 h-4 w-4" />Edit details</Button>
                    </div>
                </div>
                <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5"><CalendarDays className="h-4 w-4" />{editionDateLabel(edition)}</span>
                    <span className="inline-flex items-center gap-1.5"><MapPin className="h-4 w-4" />{editionLocationLabel(edition)}{edition.venue && edition.attendance_mode !== 'online' ? ` · ${edition.venue}` : ''}</span>
                    {series.organizer && <span className="inline-flex items-center gap-1.5"><User className="h-4 w-4" />{series.organizer}</span>}
                    {official && <a href={official} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-indigo-700 hover:underline dark:text-indigo-300"><Globe className="h-4 w-4" />Official site<ExternalLink className="h-3 w-3" /></a>}
                </div>
                <SiteStatus editionId={edition.id} lastCrawledAt={edition.last_crawled_at} crawlError={edition.crawl_error} hasWebsite={!!official} />
            </header>

            {data.missing.length > 0 && (
                <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">
                    <div className="flex gap-2">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <p><span className="font-medium">Required details still missing:</span> {data.missing.map((m) => REQUIRED_FIELD_LABELS[m] ?? m).join(', ')}.</p>
                    </div>
                    <Button size="sm" variant="outline" className="bg-white dark:bg-transparent" onClick={() => setEditing(true)}>Fill in</Button>
                </div>
            )}

            <ChangesReview changes={data.changes} sources={sourceMap} />

            {data.siblings.length > 1 && (
                <nav aria-label="Other editions" className="flex gap-2 overflow-x-auto pb-1">
                    {data.siblings.map((s) => {
                        const current = s.id === edition.id
                        return (
                            <Link key={s.id} href={`/library/${s.id}`} aria-current={current ? 'page' : undefined}
                                className={`min-w-[150px] shrink-0 space-y-1 rounded-xl border p-3 text-sm transition-colors ${current ? 'border-indigo-500 ring-1 ring-indigo-500' : 'border-border hover:bg-muted/40'}`}>
                                <p className="font-semibold">{s.year}{s.city ? ` · ${s.city}` : ''}</p>
                                <p className="text-xs text-muted-foreground">{editionDateLabel(s)}</p>
                                <ParticipationBadge participation={s.participation} />
                            </Link>
                        )
                    })}
                </nav>
            )}

            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
                <div className="min-w-0 space-y-6">
                    <Section id="about" title="About">
                        {series.description ? <p className="text-sm leading-relaxed">{series.description}</p> : <p className="text-sm text-muted-foreground">No description yet.</p>}
                        <dl className="grid grid-cols-2 gap-3 pt-1 sm:grid-cols-3">
                            <Fact label="Format" value={series.format ? FORMAT_LABELS[series.format] : null} />
                            <Fact label="Runs" value={series.frequency ? FREQUENCY_LABELS[series.frequency] : null} />
                            <Fact label="Attendance" value={edition.attendance_mode ? MODE_LABELS[edition.attendance_mode] : null} />
                            <Fact label="Takes exhibitors" value={yesNo(edition.accepts_exhibitors)} />
                            <Fact label="Takes sponsors" value={yesNo(edition.accepts_sponsors)} />
                            <Fact label="Categories" value={series.categories.length ? series.categories.map(categoryLabel).join(', ') : null} />
                            {edition.venue_address && <Fact label="Venue address" value={edition.venue_address} />}
                            {seriesSite && seriesSite !== official && <Fact label="Series website" value={<a href={seriesSite} target="_blank" rel="noopener noreferrer" className="break-all text-indigo-700 hover:underline dark:text-indigo-300">{seriesSite}</a>} />}
                        </dl>
                    </Section>

                    <DocumentsSection detail={data} />

                    {edition.attendance_mode !== 'online' && <OfficialHotels editionId={edition.id} hotelNotes={data.logistics?.hotel_notes} />}

                    {optional.filter((o) => o.filled).map((o) => <div key={o.key}>{o.node}</div>)}

                    <Section id="evidence" title="Sources & evidence" count={data.facts.length}>
                        {facts.length === 0 ? (
                            <p className="text-sm text-muted-foreground">No recorded sources for this edition yet.</p>
                        ) : (
                            <ul className="space-y-3">
                                {facts.map(({ field, list }) => (
                                    <li key={field} className="space-y-1">
                                        <p className="text-sm font-medium">{FIELD_LABELS[field] ?? field.replace(/_/g, ' ')}</p>
                                        <ul className="space-y-1 border-l-2 border-border pl-3">
                                            {list.map((f) => {
                                                const href = safeHttpUrl(f.source?.url)
                                                return (
                                                    <li key={f.id} className={`text-xs ${f.is_current ? '' : 'text-muted-foreground line-through decoration-muted-foreground/40'}`}>
                                                        <span className="text-sm">{displayValue(f.value)}</span>
                                                        <span className="text-muted-foreground"> — {f.source ? (href ? <a href={href} target="_blank" rel="noopener noreferrer" className="hover:underline">{f.source.title || SOURCE_TYPES[f.source.source_type]}</a> : (f.source.title || SOURCE_TYPES[f.source.source_type])) : 'Manual entry'}
                                                            {' · '}{new Date(f.verified_at ?? f.extracted_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</span>
                                                        {f.quote && f.quote !== 'Entered manually in Eventra' && <q className="mt-0.5 block italic text-muted-foreground">{f.quote}</q>}
                                                    </li>
                                                )
                                            })}
                                        </ul>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </Section>

                    {empty.length > 0 && (
                        <p className="rounded-2xl border border-dashed border-border p-4 text-sm text-muted-foreground">
                            <span className="font-medium text-foreground">Not collected yet:</span> {empty.map((o) => o.title).join(', ')}. Upload the organizer&apos;s documents above to fill them in.
                        </p>
                    )}
                </div>

                <aside className="space-y-6">
                    <ParticipationPanel editionId={edition.id} seriesId={series.id} participation={participation} eventId={edition.legacy_event_id} />
                    <section aria-labelledby="contacts" className="space-y-3 rounded-2xl border border-border bg-card p-5">
                        <h2 id="contacts" className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Organizer contacts</h2>
                        {data.contacts.length === 0 ? (
                            <p className="text-sm text-muted-foreground">No contacts recorded.</p>
                        ) : (
                            <ul className="space-y-3">
                                {data.contacts.map((c) => (
                                    <li key={c.id} className="text-sm">
                                        <p className="font-medium">{c.name}</p>
                                        <p className="text-xs text-muted-foreground">{[CONTACT_ROLES[c.role], c.title].filter(Boolean).join(' · ')}{c.edition_id ? ` · ${edition.year} only` : ''}</p>
                                        {c.email && <a href={`mailto:${c.email}`} className="break-all text-xs text-indigo-700 hover:underline dark:text-indigo-300">{c.email}</a>}
                                        {c.phone && <p className="text-xs">{c.phone}</p>}
                                    </li>
                                ))}
                            </ul>
                        )}
                    </section>
                </aside>
            </div>

            {editing && <EditionEditDialog open onOpenChange={setEditing} edition={edition} series={series} editionCount={data.siblings.length} />}
        </div>
    )
}
