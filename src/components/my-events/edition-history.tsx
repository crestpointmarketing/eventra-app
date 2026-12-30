'use client'

import { useState } from 'react'
import Link from 'next/link'
import { BedDouble, CalendarDays, ExternalLink, FileUp, Library, MapPin, Pencil, Plane, Plus, Star, Trash2 } from 'lucide-react'
import { useDeleteCost } from '@/hooks/useAtlas'
import { useIsAdmin } from '@/hooks/useIsAdmin'
import { useDeleteAttendee, useDeleteStay, useTravelTotals } from '@/hooks/useMyEvents'
import { ParticipationBadge } from '@/components/atlas/atlas-badges'
import { AttendeeDialog, ReviewDialog, StayDialog } from '@/components/my-events/history-dialogs'
import { CostDialog, ParticipationDialog } from '@/components/my-events/participation-dialogs'
import { Button } from '@/components/ui/button'
import { formatDateOnly } from '@/lib/date-only'
import { PAYMENT_LABELS, STAGE_LABELS, TOOK_PART, editionDateLabel, editionLocationLabel, editionTiming, formatMoney } from '@/lib/atlas/types'
import { formatMinor } from '@/lib/trips/plan'
import {
    ATTENDEE_STATUS_LABELS,
    GO_AGAIN_LABELS,
    ROLE_LABELS,
    editionSummary,
    moneyLabel,
    stayNights,
    type Attendee,
    type HistoryCost,
    type HistoryEdition,
    type Review,
    type Stay,
} from '@/lib/my-events/history'
import { cn } from '@/lib/utils'

export function DemoBadge({ className }: { className?: string }) {
    return <span className={cn('inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200', className)} title="Placeholder data, not a real record">Demo</span>
}

export function Rating({ value }: { value: number | null }) {
    if (value === null) return <span className="text-muted-foreground">Not rated</span>
    return (
        <span className="inline-flex items-center gap-1" aria-label={`${value} of 5`}>
            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
            <span className="tabular-nums">{value}</span><span className="text-muted-foreground">/ 5</span>
        </span>
    )
}

const iconButton = 'rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500'
const dangerButton = 'rounded p-1 text-muted-foreground hover:bg-red-50 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 dark:hover:bg-red-950'

function stayLine(stay: Stay) {
    const nights = stayNights(stay)
    const dates = stay.check_in && stay.check_out ? `${formatDateOnly(stay.check_in)} – ${formatDateOnly(stay.check_out)}` : stay.check_in ? `From ${formatDateOnly(stay.check_in)}` : 'Dates unknown'
    return [dates, nights !== null && `${nights} ${nights === 1 ? 'night' : 'nights'}`, stay.occupants > 1 && `shared by ${stay.occupants}`, stay.nightly_rate_minor !== null && `${formatMinor(stay.nightly_rate_minor, stay.currency)} a night`].filter(Boolean).join(' · ')
}

function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
    return (
        <div className="space-y-2">
            <div className="flex items-center justify-between gap-3">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
                {action}
            </div>
            {children}
        </div>
    )
}

/** One year of the company's history with an event: decision, money, people, lodging, review. */
export function EditionHistory({ edition, today, seriesId }: { edition: HistoryEdition; today: string; seriesId?: string }) {
    const p = edition.participation
    const summary = editionSummary(edition)
    const past = editionTiming(edition, today) === 'past'
    const removeAttendee = useDeleteAttendee()
    const removeStay = useDeleteStay()
    const [attendeeDialog, setAttendeeDialog] = useState<{ attendee: Attendee | null } | null>(null)
    const [stayDialog, setStayDialog] = useState<{ attendee: Attendee; stay: Stay | null } | null>(null)
    const [reviewDialog, setReviewDialog] = useState(false)
    const [participationDialog, setParticipationDialog] = useState(false)
    const [costDialog, setCostDialog] = useState<{ cost: HistoryCost | null } | null>(null)
    const removeCost = useDeleteCost()
    const { data: isAdmin } = useIsAdmin()
    const travel = (useTravelTotals().data ?? []).filter((t) => t.edition_id === edition.id)
    const review: Review | null = p?.review ?? null
    const total = moneyLabel(summary.total)

    return (
        <section id={`year-${edition.id}`} aria-labelledby={`title-${edition.id}`} className="scroll-mt-20 rounded-2xl border border-border bg-card">
            <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border p-5">
                <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                        <h2 id={`title-${edition.id}`} className="text-lg font-semibold">{edition.year}</h2>
                        <ParticipationBadge participation={p} />
                        {summary.hasDemo && <DemoBadge />}
                    </div>
                    <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
                        <span className="inline-flex items-center gap-1.5"><CalendarDays className="h-4 w-4" aria-hidden="true" />{editionDateLabel(edition)}</span>
                        <span className="inline-flex items-center gap-1.5"><MapPin className="h-4 w-4" aria-hidden="true" />{editionLocationLabel(edition)}</span>
                    </p>
                </div>
                <div className="flex flex-wrap gap-2">
                    {!past && edition.attendance_mode !== 'online' && summary.tookPart && (
                        <Button asChild size="sm" variant="outline"><Link href={`/trips/new?edition=${edition.id}`}><Plane className="mr-1.5 h-3.5 w-3.5" />Plan a trip</Link></Button>
                    )}
                    {isAdmin && seriesId && (
                        <Button asChild size="sm" variant="outline"><Link href={`/my-events/import?event=${seriesId}&year=${edition.year}`}><FileUp className="mr-1.5 h-3.5 w-3.5" />Add from a document</Link></Button>
                    )}
                    <Button asChild size="sm" variant="outline"><Link href={`/library/${edition.id}`}><Library className="mr-1.5 h-3.5 w-3.5" />Event details</Link></Button>
                </div>
            </header>

            {!p ? (
                <div className="flex flex-wrap items-center justify-between gap-3 p-5">
                    <p className="text-sm text-muted-foreground">No record for this year. Track it to note whether your company goes, then add costs, people and the review.</p>
                    <Button size="sm" onClick={() => setParticipationDialog(true)}><Plus className="mr-1.5 h-3.5 w-3.5" />Track this year</Button>
                </div>
            ) : (
                <div className="grid gap-6 p-5 lg:grid-cols-2">
                    <div className="space-y-6">
                        <Section title="Decision" action={<Button size="sm" variant="ghost" onClick={() => setParticipationDialog(true)}><Pencil className="mr-1 h-3.5 w-3.5" />Edit</Button>}>
                            <dl className="space-y-1.5 text-sm">
                                {TOOK_PART.includes(p.participation_type) && <div className="flex gap-2"><dt className="w-24 shrink-0 text-muted-foreground">Stage</dt><dd>{STAGE_LABELS[p.stage]}</dd></div>}
                                {p.owner_names && <div className="flex gap-2"><dt className="w-24 shrink-0 text-muted-foreground">Owners</dt><dd>{p.owner_names}</dd></div>}
                                {(p.package_name || p.booth_number) && <div className="flex gap-2"><dt className="w-24 shrink-0 text-muted-foreground">Package</dt><dd>{[p.package_name, p.booth_number && `Booth ${p.booth_number}`].filter(Boolean).join(' · ')}</dd></div>}
                                {p.decision_notes && <div className="flex gap-2"><dt className="w-24 shrink-0 text-muted-foreground">Notes</dt><dd className="whitespace-pre-line">{p.decision_notes}</dd></div>}
                                {p.outcome && <div className="flex gap-2"><dt className="w-24 shrink-0 text-muted-foreground">Outcome</dt><dd className="whitespace-pre-line">{p.outcome}</dd></div>}
                                {!p.owner_names && !p.package_name && !p.booth_number && !p.decision_notes && !p.outcome && <p className="text-muted-foreground">Nothing noted.</p>}
                            </dl>
                            {p.event_id && (
                                <Link href={`/events/${p.event_id}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-indigo-700 hover:underline dark:text-indigo-300">
                                    Tasks and files for this year <ExternalLink className="h-3.5 w-3.5" />
                                </Link>
                            )}
                        </Section>

                        <Section title="Costs" action={<Button size="sm" variant="ghost" onClick={() => setCostDialog({ cost: null })}><Plus className="mr-1 h-3.5 w-3.5" />Add cost</Button>}>
                            {p.costs.length === 0 && summary.lodging.length === 0 ? (
                                <p className="text-sm text-muted-foreground">No costs recorded.</p>
                            ) : (
                                <ul className="divide-y divide-border text-sm">
                                    {p.costs.map((c) => (
                                        <li key={c.id} className="flex items-start justify-between gap-3 py-1.5">
                                            <span className="min-w-0">
                                                <span className="break-words">{c.item}</span>{c.is_demo && <DemoBadge className="ml-1.5" />}
                                                <span className="block text-xs text-muted-foreground">{[c.vendor, PAYMENT_LABELS[c.payment_status], c.invoice_number && `Invoice ${c.invoice_number}`].filter(Boolean).join(' · ')}</span>
                                                {c.notes && <span className="block text-xs text-muted-foreground">{c.notes}</span>}
                                            </span>
                                            <span className="flex shrink-0 items-center gap-0.5">
                                                <span className="mr-1 tabular-nums">{formatMoney(c.amount, c.currency)}</span>
                                                <button type="button" className={iconButton} aria-label={`Edit ${c.item}`} onClick={() => setCostDialog({ cost: c })}><Pencil className="h-3.5 w-3.5" /></button>
                                                {isAdmin && (
                                                    <button type="button" className={dangerButton} aria-label={`Delete ${c.item}`} disabled={removeCost.isPending}
                                                        onClick={() => { if (window.confirm(`Delete "${c.item}" (${formatMoney(c.amount, c.currency)})? This cannot be undone.`)) removeCost.mutate(c.id) }}>
                                                        <Trash2 className="h-3.5 w-3.5" />
                                                    </button>
                                                )}
                                            </span>
                                        </li>
                                    ))}
                                    {summary.lodging.length > 0 && (
                                        <li className="flex items-start justify-between gap-3 py-1.5">
                                            <span>Lodging<span className="block text-xs text-muted-foreground">{summary.nights} {summary.nights === 1 ? 'night' : 'nights'} recorded</span></span>
                                            <span className="shrink-0 tabular-nums">{moneyLabel(summary.lodging)}</span>
                                        </li>
                                    )}
                                </ul>
                            )}
                            {total && (
                                <p className="flex justify-between border-t border-border pt-2 text-sm font-semibold"><span>Total recorded</span><span className="tabular-nums">{total}</span></p>
                            )}
                            {travel.map((t) => (
                                <p key={t.currency} className="rounded-lg bg-muted/40 px-2.5 py-1.5 text-xs text-muted-foreground">
                                    <Plane className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />
                                    Approved travel: {t.trips} {t.trips === 1 ? 'trip' : 'trips'}, {formatMinor(t.planned_minor, t.currency)} planned{t.actual_minor > 0 && <>, {formatMinor(t.actual_minor, t.currency)} booked or paid so far</>}
                                    {t.unpriced > 0 && <>, {t.unpriced} {t.unpriced === 1 ? 'item' : 'items'} not priced</>}. Shown separately and not in the total: a trip&apos;s hotel may also be recorded as a stay.
                                </p>
                            ))}
                            {summary.unknownAmounts > 0 && (
                                <p className="text-xs text-amber-700 dark:text-amber-300">{summary.unknownAmounts} {summary.unknownAmounts === 1 ? 'stay has' : 'stays have'} no amount yet and {summary.unknownAmounts === 1 ? 'is' : 'are'} not in the total.</p>
                            )}
                        </Section>
                    </div>

                    <div className="space-y-6">
                        <Section title={`People (${summary.people})`} action={<Button size="sm" variant="ghost" onClick={() => setAttendeeDialog({ attendee: null })}><Plus className="mr-1 h-3.5 w-3.5" />Add person</Button>}>
                            {p.attendees.length === 0 ? (
                                <p className="text-sm text-muted-foreground">Nobody listed yet.</p>
                            ) : (
                                <ul className="space-y-3">
                                    {p.attendees.map((a) => (
                                        <li key={a.id} className="rounded-xl border border-border p-3">
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="min-w-0">
                                                    <p className={cn('break-words text-sm font-medium', a.status === 'cancelled' && 'text-muted-foreground line-through')}>{a.name}{a.is_demo && <DemoBadge className="ml-1.5 no-underline" />}</p>
                                                    <p className="text-xs text-muted-foreground">{ROLE_LABELS[a.role]} · {ATTENDEE_STATUS_LABELS[a.status]}{a.trip_request_id && <> · <Link href={`/trips/${a.trip_request_id}`} className="text-indigo-700 hover:underline dark:text-indigo-300">Trip request</Link></>}</p>
                                                    {a.notes && <p className="mt-1 whitespace-pre-line text-xs text-muted-foreground">{a.notes}</p>}
                                                </div>
                                                <div className="flex shrink-0 gap-0.5">
                                                    <button type="button" className={iconButton} aria-label={`Edit ${a.name}`} onClick={() => setAttendeeDialog({ attendee: a })}><Pencil className="h-3.5 w-3.5" /></button>
                                                    <button type="button" className={dangerButton} aria-label={`Remove ${a.name}`} disabled={removeAttendee.isPending}
                                                        onClick={() => { if (window.confirm(`Remove ${a.name} from ${edition.name}? Their stays are removed too. This cannot be undone.`)) removeAttendee.mutate(a.id) }}>
                                                        <Trash2 className="h-3.5 w-3.5" />
                                                    </button>
                                                </div>
                                            </div>
                                            <ul className="mt-2 space-y-1.5">
                                                {a.stays.map((s) => (
                                                    <li key={s.id} className="flex items-start justify-between gap-2 rounded-lg bg-muted/40 px-2.5 py-1.5 text-xs">
                                                        <span className="flex min-w-0 gap-2">
                                                            <BedDouble className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                                                            <span className="min-w-0">
                                                                <span className="break-words font-medium">{s.hotel_name}</span>
                                                                <span className="block text-muted-foreground">{stayLine(s)}</span>
                                                            </span>
                                                        </span>
                                                        <span className="flex shrink-0 items-center gap-0.5">
                                                            <span className="mr-1 tabular-nums">{s.total_minor === null ? <span className="text-muted-foreground">Amount unknown</span> : formatMinor(s.total_minor, s.currency)}</span>
                                                            <button type="button" className={iconButton} aria-label={`Edit stay at ${s.hotel_name} for ${a.name}`} onClick={() => setStayDialog({ attendee: a, stay: s })}><Pencil className="h-3 w-3" /></button>
                                                            <button type="button" className={dangerButton} aria-label={`Remove stay at ${s.hotel_name} for ${a.name}`} disabled={removeStay.isPending}
                                                                onClick={() => { if (window.confirm(`Remove the stay at ${s.hotel_name} for ${a.name}? This cannot be undone.`)) removeStay.mutate(s.id) }}>
                                                                <Trash2 className="h-3 w-3" />
                                                            </button>
                                                        </span>
                                                    </li>
                                                ))}
                                            </ul>
                                            <button type="button" className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-indigo-700 hover:underline dark:text-indigo-300" onClick={() => setStayDialog({ attendee: a, stay: null })}>
                                                <Plus className="h-3 w-3" />Add a stay
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </Section>

                        <Section title="Review" action={<Button size="sm" variant="ghost" onClick={() => setReviewDialog(true)}>{review ? <><Pencil className="mr-1 h-3.5 w-3.5" />Edit</> : <><Plus className="mr-1 h-3.5 w-3.5" />Write review</>}</Button>}>
                            {!review ? (
                                <p className="text-sm text-muted-foreground">{past ? 'No review yet. Write one while it is fresh: it is the first thing shown when next year is decided.' : 'Written after the event.'}</p>
                            ) : (
                                <div className="space-y-2 text-sm">
                                    <p className="flex flex-wrap items-center gap-x-4 gap-y-1">
                                        <Rating value={review.rating} />
                                        {review.go_again && <span className="font-medium">{GO_AGAIN_LABELS[review.go_again]}</span>}
                                        {review.is_demo && <DemoBadge />}
                                    </p>
                                    <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                                        <span>Leads: {review.leads_captured ?? 'Unknown'}</span>
                                        <span>Meetings: {review.meetings_held ?? 'Unknown'}</span>
                                        <span>Pipeline: {review.pipeline_minor === null ? 'Unknown' : formatMinor(review.pipeline_minor, review.currency)}</span>
                                        {summary.costPerLead && <span>Cost per lead: {formatMinor(summary.costPerLead.minor, summary.costPerLead.currency)}</span>}
                                    </p>
                                    {review.summary && <p className="whitespace-pre-line">{review.summary}</p>}
                                    {review.went_well && <p className="whitespace-pre-line"><span className="text-muted-foreground">Went well: </span>{review.went_well}</p>}
                                    {review.to_improve && <p className="whitespace-pre-line"><span className="text-muted-foreground">Next time: </span>{review.to_improve}</p>}
                                </div>
                            )}
                        </Section>
                    </div>
                </div>
            )}

            {participationDialog && <ParticipationDialog open onOpenChange={setParticipationDialog} editionId={edition.id} participation={p} />}
            {p && costDialog && <CostDialog open onOpenChange={(o) => { if (!o) setCostDialog(null) }} participationId={p.id} cost={costDialog.cost ? { contract_status: null, invoice_number: null, notes: null, ...costDialog.cost } : null} />}
            {p && attendeeDialog && <AttendeeDialog open onOpenChange={(o) => { if (!o) setAttendeeDialog(null) }} participationId={p.id} attendee={attendeeDialog.attendee} past={past} />}
            {p && stayDialog && <StayDialog open onOpenChange={(o) => { if (!o) setStayDialog(null) }} attendee={stayDialog.attendee} stay={stayDialog.stay} editionId={edition.id} />}
            {p && reviewDialog && <ReviewDialog open onOpenChange={setReviewDialog} participationId={p.id} review={review} editionName={edition.name} />}
        </section>
    )
}
