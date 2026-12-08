'use client'

import { use, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { AlertTriangle, ArrowLeft, CalendarDays, MapPin } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { BookingBadge, TripStatusBadge } from '@/components/trips/trip-badges'
import { FlightSection, HotelSection, OtherCostsSection, PassSection, TripBasics } from '@/components/trips/trip-sections'
import { useAtlasEdition } from '@/hooks/useAtlas'
import { useEditionHotels, useTravelSetup, useTrip, useTripMutation } from '@/hooks/useTrips'
import { cancelTrip, decideTrip, deleteDraftTrip, recordBooking, submitTrip, withdrawTrip, type Trip, type TripItem, type TravelSetup } from '@/lib/api/trips'
import { editionDateLabel, editionLocationLabel } from '@/lib/atlas/types'
import { formatDateOnly } from '@/lib/date-only'
import {
    BOOKING_LABELS, KIND_LABELS, PURPOSE_LABELS, dateWindowIssue, formatMinor, fromMinor, itemTotals, policyIssues, toMinor, tripDays,
    type BookingStatus, type TripItemKind,
} from '@/lib/trips/plan'

const KIND_ORDER: TripItemKind[] = ['ticket', 'flight', 'hotel', 'ground', 'meals', 'other']

/** Costs by kind, with what is over policy; used by the traveler, approver and payer alike. */
function CostSummary({ trip, setup }: { trip: Trip; setup: TravelSetup }) {
    const totals = itemTotals(trip.items)
    const days = trip.depart_on && trip.return_on ? tripDays(trip.depart_on, trip.return_on) : 0
    const issues = days ? policyIssues(trip.items, setup.policy, days) : []
    return (
        <div className="space-y-3">
            <dl className="space-y-1.5 text-sm">
                {KIND_ORDER.filter((k) => totals.byKind[k] !== undefined).map((k) => (
                    <div key={k} className="flex justify-between gap-3"><dt className="text-muted-foreground">{KIND_LABELS[k]}</dt><dd>{formatMinor(totals.byKind[k], trip.currency)}</dd></div>
                ))}
                <div className="flex justify-between gap-3 border-t border-border pt-2 text-base font-semibold"><dt>Total</dt><dd>{formatMinor(totals.total, trip.currency)}</dd></div>
            </dl>
            {totals.unpriced > 0 && <p className="text-xs text-amber-700 dark:text-amber-300">{totals.unpriced} cost{totals.unpriced === 1 ? ' has' : 's have'} no amount yet.</p>}
            {issues.map((i) => <p key={i.message} className="flex gap-1.5 text-xs text-amber-700 dark:text-amber-300"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />{i.message}</p>)}
        </div>
    )
}

function TravelerActions({ trip, setup }: { trip: Trip; setup: TravelSetup }) {
    const router = useRouter()
    const editable = trip.status === 'draft' || trip.status === 'returned'
    const days = trip.depart_on && trip.return_on ? tripDays(trip.depart_on, trip.return_on) : 0
    const over = days > 0 && policyIssues(trip.items, setup.policy, days).length > 0
    const [reason, setReason] = useState(trip.over_policy_reason ?? '')
    const me = setup.members.find((m) => m.user_id === setup.me)
    const supervisor = setup.members.find((m) => m.user_id === me?.supervisor_user_id)
    const submit = useTripMutation(() => submitTrip(trip.id, over ? reason : null), `Sent to ${supervisor?.name ?? 'your supervisor'} for approval`)
    const withdraw = useTripMutation(() => withdrawTrip(trip.id), 'Withdrawn; you can edit it again')
    const cancel = useTripMutation((note: string | null) => cancelTrip(trip.id, note), 'Trip cancelled')
    const remove = useTripMutation(() => deleteDraftTrip(trip.id), 'Draft deleted')
    return (
        <div className="space-y-3">
            {editable && (
                <>
                    {!supervisor && <p className="text-xs text-amber-700 dark:text-amber-300">No supervisor is set for you. Ask an administrator to set one in Settings → Travel before you submit.</p>}
                    {over && (
                        <div className="space-y-1.5">
                            <Label htmlFor="over-reason">Why the costs over policy are needed</Label>
                            <Textarea id="over-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Official hotel is the only one within walking distance…" />
                        </div>
                    )}
                    <Button className="w-full" disabled={submit.isPending || !supervisor} onClick={() => submit.mutate(undefined)}>
                        {submit.isPending ? 'Sending…' : `Submit to ${supervisor?.name ?? 'supervisor'}`}
                    </Button>
                    {trip.status === 'draft' && trip.version === 0 && (
                        <Button variant="ghost" className="w-full" disabled={remove.isPending} onClick={() => { if (window.confirm('Delete this draft?')) remove.mutate(undefined, { onSuccess: () => router.push('/trips') }) }}>Delete draft</Button>
                    )}
                </>
            )}
            {(trip.status === 'submitted' || trip.status === 'approved') && (
                <Button variant="outline" className="w-full" disabled={withdraw.isPending} onClick={() => { if (window.confirm('Withdraw this request to change it? It will need approval again.')) withdraw.mutate(undefined) }}>Withdraw to change</Button>
            )}
            {trip.status !== 'cancelled' && trip.status !== 'rejected' && !(trip.status === 'draft' && trip.version === 0) && (
                <Button variant="ghost" className="w-full text-red-600 hover:text-red-700" disabled={cancel.isPending} onClick={() => {
                    const note = window.prompt('Cancel this trip? Anything already booked stays recorded for the payer. Reason (optional):')
                    if (note !== null) cancel.mutate(note || null)
                }}>Cancel trip</Button>
            )}
        </div>
    )
}

function ApproverPanel({ trip }: { trip: Trip }) {
    const [note, setNote] = useState('')
    const decide = useTripMutation((d: 'approved' | 'rejected' | 'returned') => decideTrip(trip.id, trip.version, d, note.trim() || null),
        (_r, d) => (d === 'approved' ? 'Approved; sent to the payer' : d === 'returned' ? 'Returned to the traveler' : 'Rejected'))
    return (
        <section className="space-y-3 rounded-2xl border border-indigo-200 bg-indigo-50/60 p-5 dark:border-indigo-900 dark:bg-indigo-950/40">
            <h2 className="text-base font-semibold">Your decision</h2>
            <p className="text-sm">Submitted {trip.submitted_at ? new Date(trip.submitted_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''} · version {trip.version} · total <strong>{formatMinor(trip.total_minor, trip.currency)}</strong></p>
            {trip.over_policy && <p className="text-sm text-amber-800 dark:text-amber-200"><strong>Over policy.</strong> Reason given: {trip.over_policy_reason}</p>}
            {trip.date_reason && <p className="text-sm"><strong>Dates:</strong> {trip.date_reason}</p>}
            <div className="space-y-1.5"><Label htmlFor="decision-note">Note to the traveler (needed to return or reject)</Label><Textarea id="decision-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></div>
            <div className="flex flex-wrap gap-2">
                <Button disabled={decide.isPending} onClick={() => decide.mutate('approved')}>Approve</Button>
                <Button variant="outline" disabled={decide.isPending} onClick={() => decide.mutate('returned')}>Return for changes</Button>
                <Button variant="ghost" className="text-red-600 hover:text-red-700" disabled={decide.isPending} onClick={() => decide.mutate('rejected')}>Reject</Button>
            </div>
        </section>
    )
}

function BookingRow({ trip, item, canBook }: { trip: Trip; item: TripItem; canBook: boolean }) {
    const [status, setStatus] = useState<BookingStatus>(item.booking_status)
    const [actual, setActual] = useState(fromMinor(item.actual_minor ?? item.amount_minor))
    const [conf, setConf] = useState(item.confirmation_ref ?? '')
    const save = useTripMutation(() => {
        const minor = actual.trim() ? toMinor(actual) : null
        if (actual.trim() && minor === null) throw new Error('Enter the amount in dollars, like 189.50.')
        return recordBooking(item.id, status, minor, conf.trim() || null, null)
    }, 'Booking recorded')
    const diff = item.actual_minor !== null && item.amount_minor !== null ? item.actual_minor - item.amount_minor : 0
    const d = item.details
    const detailText = [d.airline, d.outbound, d.inbound, d.shared_with && `shared with ${d.shared_with}`, item.kind === 'hotel' && `${item.quantity} nights`].filter(Boolean).join(' · ')
    return (
        <li className="space-y-2 rounded-xl border border-border p-3 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="min-w-0">
                    <p className="font-medium">{KIND_LABELS[item.kind]}: {item.label}</p>
                    {detailText && <p className="text-xs text-muted-foreground">{detailText}</p>}
                </div>
                <div className="text-right">
                    <p className="font-semibold">{item.uses_included_pass ? 'Included' : formatMinor(item.amount_minor, trip.currency)}</p>
                    <BookingBadge status={item.booking_status} />
                    {item.actual_minor !== null && <p className={`text-xs ${diff > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-muted-foreground'}`}>Actual {formatMinor(item.actual_minor, trip.currency)}{diff ? ` (${diff > 0 ? '+' : ''}${formatMinor(diff, trip.currency)})` : ''}</p>}
                    {item.confirmation_ref && <p className="text-xs text-muted-foreground">Ref {item.confirmation_ref}</p>}
                </div>
            </div>
            {canBook && (
                <form className="grid gap-2 sm:grid-cols-[130px_120px_1fr_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined) }}>
                    <div className="space-y-1"><Label htmlFor={`s-${item.id}`} className="text-xs">Status</Label>
                        <select id={`s-${item.id}`} className="h-9 w-full rounded-lg border border-input bg-card px-2 text-sm" value={status} onChange={(e) => setStatus(e.target.value as BookingStatus)}>
                            {(Object.keys(BOOKING_LABELS) as BookingStatus[]).map((s) => <option key={s} value={s}>{BOOKING_LABELS[s]}</option>)}
                        </select>
                    </div>
                    <div className="space-y-1"><Label htmlFor={`a-${item.id}`} className="text-xs">Actual (USD)</Label><Input id={`a-${item.id}`} className="h-9" inputMode="decimal" value={actual} onChange={(e) => setActual(e.target.value)} /></div>
                    <div className="space-y-1"><Label htmlFor={`c-${item.id}`} className="text-xs">Confirmation number</Label><Input id={`c-${item.id}`} className="h-9" value={conf} onChange={(e) => setConf(e.target.value)} /></div>
                    <Button size="sm" type="submit" disabled={save.isPending}>Save</Button>
                </form>
            )}
        </li>
    )
}

export default function TripPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = use(params)
    const { data: trip, isLoading, error } = useTrip(id)
    const { data: setup } = useTravelSetup()
    const { data: detail } = useAtlasEdition(trip?.edition_id ?? '')
    const { data: hotels } = useEditionHotels(trip?.edition_id)

    if (isLoading || (trip && !setup)) return <p className="mx-auto max-w-6xl px-4 py-6 text-sm text-muted-foreground sm:px-8">Loading trip…</p>
    if (error) return <p role="alert" className="mx-auto max-w-6xl px-4 py-6 text-sm text-red-600 sm:px-8">{error instanceof Error ? error.message : 'This trip could not be loaded.'}</p>
    if (!trip || !setup) return <div className="mx-auto max-w-6xl space-y-2 px-4 py-6 sm:px-8"><p className="text-sm">This trip does not exist, or you do not have access to it.</p><Link href="/trips" className="text-sm text-indigo-700 hover:underline dark:text-indigo-300">Back to Trips</Link></div>

    const mine = trip.traveler_id === setup.me
    const editable = mine && (trip.status === 'draft' || trip.status === 'returned')
    const canDecide = trip.status === 'submitted' && !mine && (trip.approver_id === setup.me || setup.isAdmin)
    const canBook = ['approved', 'booking', 'booked'].includes(trip.status) && (setup.isPayer || setup.isAdmin)
    const name = (uid: string | null) => setup.members.find((m) => m.user_id === uid)?.name ?? 'Unknown'
    const edition = trip.edition
    const lastDecision = trip.approvals[0]
    const dateIssue = detail ? dateWindowIssue(detail.edition, trip.depart_on, trip.return_on, setup.policy.flexible_days) : null

    return (
        <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-8">
            <Link href="/trips" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" />Trips</Link>
            <header className="space-y-2">
                <div className="flex flex-wrap items-center gap-2"><TripStatusBadge status={trip.status} />{trip.over_policy && <span className="text-xs font-medium text-amber-700 dark:text-amber-300">Over policy</span>}</div>
                <h1 className="text-2xl font-semibold">{mine ? 'Your trip to ' : `${name(trip.traveler_id)}'s trip to `}{edition ? <Link href={`/library/${edition.id}`} className="hover:underline">{edition.name}</Link> : 'an event'}</h1>
                {edition && (
                    <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
                        <span className="inline-flex items-center gap-1.5"><CalendarDays className="h-4 w-4" />Event: {editionDateLabel(edition as never)}</span>
                        <span className="inline-flex items-center gap-1.5"><MapPin className="h-4 w-4" />{editionLocationLabel(edition as never)}{edition.venue ? ` · ${edition.venue}` : ''}</span>
                        <span>Travel: {trip.depart_on && trip.return_on ? `${formatDateOnly(trip.depart_on)} – ${formatDateOnly(trip.return_on)}` : 'dates not set'} · {PURPOSE_LABELS[trip.purpose]}</span>
                    </div>
                )}
            </header>

            {(trip.status === 'returned' || trip.status === 'rejected') && trip.decision_note && (
                <div className={`rounded-2xl border p-4 text-sm ${trip.status === 'rejected' ? 'border-red-200 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-100' : 'border-orange-200 bg-orange-50 text-orange-900 dark:border-orange-900 dark:bg-orange-950 dark:text-orange-100'}`}>
                    <strong>{trip.status === 'rejected' ? 'Rejected' : 'Returned for changes'} by {name(lastDecision?.approver_id ?? trip.approver_id)}:</strong> {trip.decision_note}
                </div>
            )}

            {canDecide && <ApproverPanel trip={trip} />}

            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
                <div className="min-w-0 space-y-6">
                    {editable && detail ? (
                        <>
                            <TripBasics trip={trip} detail={detail} policy={setup.policy} />
                            <PassSection trip={trip} detail={detail} />
                            <FlightSection key={`f-${trip.items.find((i) => i.kind === 'flight')?.id ?? 'new'}`} trip={trip} detail={detail} />
                            <HotelSection key={`h-${trip.items.find((i) => i.kind === 'hotel')?.id ?? 'new'}`} trip={trip} detail={detail} hotels={hotels ?? []} policy={setup.policy} />
                            <OtherCostsSection trip={trip} policy={setup.policy} />
                        </>
                    ) : editable ? (
                        <p className="text-sm text-muted-foreground">Loading the event…</p>
                    ) : (
                        <section className="space-y-3 rounded-2xl border border-border bg-card p-5">
                            <h2 className="text-base font-semibold">Costs</h2>
                            {trip.origin_airport && <p className="text-sm text-muted-foreground">Flying from {trip.origin_city ? `${trip.origin_city} (${trip.origin_airport})` : trip.origin_airport}</p>}
                            {dateIssue && trip.date_reason && <p className="text-sm"><span className="text-amber-700 dark:text-amber-300">{dateIssue.split('.')[0]}.</span> Reason: {trip.date_reason}</p>}
                            <ul className="space-y-2">
                                {[...trip.items].sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind)).map((i) => <BookingRow key={`${i.id}-${i.updated_at}`} trip={trip} item={i} canBook={canBook && i.booking_status !== 'cancelled'} />)}
                            </ul>
                            {canBook && <p className="text-xs text-muted-foreground">Record each cost as it is booked and paid. &ldquo;Booked&rdquo; does not mean paid, and a confirmation number does not mean a ticket was issued.</p>}
                        </section>
                    )}
                </div>

                <aside className="space-y-6">
                    <section className="space-y-4 rounded-2xl border border-border bg-card p-5 lg:sticky lg:top-6">
                        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Summary</h2>
                        <CostSummary trip={trip} setup={setup} />
                        {!editable && trip.total_minor !== null && <p className="text-xs text-muted-foreground">Submitted total (version {trip.version}): {formatMinor(trip.total_minor, trip.currency)}</p>}
                        <dl className="space-y-1 text-xs text-muted-foreground">
                            {trip.approver_id && <div>Approver: {name(trip.approver_id)}</div>}
                            {['approved', 'booking', 'booked'].includes(trip.status) && <div>Payer: {setup.organization.payer_user_id ? name(setup.organization.payer_user_id) : 'administrators (no payer set)'}</div>}
                        </dl>
                        {mine && <TravelerActions trip={trip} setup={setup} />}
                    </section>
                    {trip.approvals.length > 0 && (
                        <section className="space-y-2 rounded-2xl border border-border bg-card p-5">
                            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">History</h2>
                            <ul className="space-y-2 text-sm">
                                {trip.approvals.map((a) => (
                                    <li key={a.id}>
                                        <span className="font-medium capitalize">{a.decision}</span> by {name(a.approver_id)} · v{a.version} · {formatMinor(a.total_minor, a.currency)}
                                        <span className="block text-xs text-muted-foreground">{new Date(a.decided_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}{a.note ? ` — ${a.note}` : ''}</span>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}
                </aside>
            </div>
        </div>
    )
}
