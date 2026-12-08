'use client'

import { useMemo } from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Plane, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { TripStatusBadge } from '@/components/trips/trip-badges'
import { useTravelSetup, useTrips } from '@/hooks/useTrips'
import { editionDateLabel } from '@/lib/atlas/types'
import { formatDateOnly } from '@/lib/date-only'
import { formatMinor, itemTotals, PURPOSE_LABELS } from '@/lib/trips/plan'
import type { Trip } from '@/lib/api/trips'

type Tab = 'mine' | 'approve' | 'book' | 'all'

export default function TripsPage() {
    const router = useRouter()
    const pathname = usePathname()
    const params = useSearchParams()
    const { data: setup, error: setupError } = useTravelSetup()
    const { data: trips, isLoading, error } = useTrips()
    const me = setup?.me
    const canBook = !!setup && (setup.isPayer || setup.isAdmin)

    const lists = useMemo(() => {
        const all = trips ?? []
        return {
            mine: all.filter((t) => t.traveler_id === me),
            approve: all.filter((t) => t.approver_id === me && t.traveler_id !== me && t.status !== 'draft'),
            book: canBook ? all.filter((t) => ['approved', 'booking', 'booked'].includes(t.status)) : [],
            all: setup?.isAdmin ? all : [],
        }
    }, [trips, me, canBook, setup?.isAdmin])
    const waiting = { approve: lists.approve.filter((t) => t.status === 'submitted').length, book: lists.book.filter((t) => t.status !== 'booked').length }
    const tabs: { id: Tab; label: string; count?: number; show: boolean }[] = [
        { id: 'mine', label: 'My trips', show: true },
        { id: 'approve', label: 'To approve', count: waiting.approve, show: lists.approve.length > 0 || waiting.approve > 0 },
        { id: 'book', label: 'To book', count: waiting.book, show: canBook },
        { id: 'all', label: 'All company trips', show: !!setup?.isAdmin },
    ]
    const requested = params.get('tab') as Tab | null
    const tab: Tab = requested && tabs.some((t) => t.id === requested && t.show) ? requested : (waiting.approve ? 'approve' : 'mine')
    const rows = lists[tab]
    const name = (id: string | null) => setup?.members.find((m) => m.user_id === id)?.name ?? 'Unknown'

    return (
        <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-8">
            <header className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                    <h1 className="flex items-center gap-2 text-2xl font-semibold"><Plane className="h-6 w-6 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />Trips</h1>
                    <p className="text-sm text-muted-foreground">Plan a trip to an event, send it to your supervisor, and follow it until it is booked.</p>
                </div>
                <Button asChild><Link href="/trips/new"><Plus className="mr-1.5 h-4 w-4" />New trip</Link></Button>
            </header>

            {(error || setupError) && <p role="alert" className="text-sm text-red-600">{(error ?? setupError) instanceof Error ? (error ?? setupError)!.message : 'Trips could not be loaded.'}</p>}

            <div role="tablist" aria-label="Trip lists" className="flex gap-1 border-b border-border">
                {tabs.filter((t) => t.show).map((t) => (
                    <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => router.replace(`${pathname}?tab=${t.id}`, { scroll: false })}
                        className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${tab === t.id ? 'border-indigo-600 text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
                        {t.label}{t.count ? <span className="ml-1.5 rounded-full bg-indigo-600 px-1.5 py-0.5 text-xs text-white">{t.count}</span> : null}
                    </button>
                ))}
            </div>

            {isLoading ? (
                <p className="text-sm text-muted-foreground">Loading trips…</p>
            ) : rows.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                    {tab === 'mine' ? <>No trips yet. Start from an event in the <Link href="/library" className="text-indigo-700 hover:underline dark:text-indigo-300">Eventra Library</Link>, or choose <strong>New trip</strong>.</>
                        : tab === 'approve' ? 'Nothing is waiting for your approval.'
                        : tab === 'book' ? 'No approved trips to book.' : 'No trips in the company yet.'}
                </div>
            ) : (
                <ul className="space-y-2">
                    {rows.map((t) => <TripRow key={t.id} trip={t} traveler={tab === 'mine' ? null : name(t.traveler_id)} />)}
                </ul>
            )}
        </div>
    )
}

function TripRow({ trip, traveler }: { trip: Trip; traveler: string | null }) {
    const totals = itemTotals(trip.items)
    const total = trip.status === 'draft' || trip.status === 'returned' ? totals.total : trip.total_minor ?? totals.total
    return (
        <li>
            <Link href={`/trips/${trip.id}`} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 transition-colors hover:border-indigo-300 hover:bg-muted/30">
                <div className="min-w-0 space-y-1">
                    <p className="font-semibold">{trip.edition?.name ?? 'Event'}{traveler && <span className="font-normal text-muted-foreground"> · {traveler}</span>}</p>
                    <p className="text-sm text-muted-foreground">
                        {trip.depart_on && trip.return_on ? `${formatDateOnly(trip.depart_on)} – ${formatDateOnly(trip.return_on)}` : trip.edition ? editionDateLabel(trip.edition as never) : ''}
                        {trip.edition?.city ? ` · ${trip.edition.city}` : ''} · {PURPOSE_LABELS[trip.purpose]}
                    </p>
                </div>
                <div className="flex items-center gap-3">
                    {trip.over_policy && <span className="text-xs font-medium text-amber-700 dark:text-amber-300">Over policy</span>}
                    <span className="text-sm font-semibold">{formatMinor(total, trip.currency)}</span>
                    <TripStatusBadge status={trip.status} />
                </div>
            </Link>
        </li>
    )
}
