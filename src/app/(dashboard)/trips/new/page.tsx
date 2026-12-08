'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { ArrowLeft, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAtlasEdition, useAtlasList } from '@/hooks/useAtlas'
import { useTravelSetup, useTripMutation, useTrips } from '@/hooks/useTrips'
import { createTrip } from '@/lib/api/trips'
import { editionDateLabel, editionLocationLabel } from '@/lib/atlas/types'
import { localDateKey } from '@/lib/date-only'
import { PURPOSE_LABELS, suggestedDates, type TripPurpose } from '@/lib/trips/plan'

const SELECT = 'h-10 w-full rounded-lg border border-input bg-card px-3 text-sm'

/** Pick an upcoming in-person edition from the library. */
function EditionPicker() {
    const { data, isLoading } = useAtlasList()
    const [q, setQ] = useState('')
    const today = localDateKey()
    const upcoming = useMemo(() => (data ?? [])
        .filter((e) => e.attendance_mode !== 'online' && (e.date_precision !== 'exact' || (e.end_date ?? e.start_date ?? '9999') >= today))
        .filter((e) => !q.trim() || `${e.name} ${e.city ?? ''} ${e.series.organizer ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()))
        .sort((a, b) => (a.start_date ?? '9999').localeCompare(b.start_date ?? '9999')), [data, q, today])
    return (
        <section className="space-y-3">
            <Label htmlFor="edition-search">Which event?</Label>
            <div className="relative"><Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden="true" /><Input id="edition-search" className="pl-9" placeholder="Search events, cities, organizers" value={q} onChange={(e) => setQ(e.target.value)} /></div>
            {isLoading && <p className="text-sm text-muted-foreground">Loading events…</p>}
            <ul className="max-h-[60vh] space-y-2 overflow-y-auto">
                {upcoming.map((e) => (
                    <li key={e.id}>
                        <Link href={`/trips/new?edition=${e.id}`} className="block rounded-xl border border-border p-3 text-sm hover:border-indigo-300 hover:bg-muted/30">
                            <span className="font-medium">{e.name}</span>
                            <span className="block text-xs text-muted-foreground">{editionDateLabel(e)} · {editionLocationLabel(e)}</span>
                        </Link>
                    </li>
                ))}
                {!isLoading && upcoming.length === 0 && <li className="text-sm text-muted-foreground">No upcoming in-person events match. Add the event to the Eventra Library first.</li>}
            </ul>
        </section>
    )
}

function NewTripForm({ editionId }: { editionId: string }) {
    const router = useRouter()
    const { data, isLoading, error } = useAtlasEdition(editionId)
    const { data: setup } = useTravelSetup()
    const { data: trips } = useTrips()
    const me = setup?.members.find((m) => m.user_id === setup.me)
    const existing = trips?.find((t) => t.edition_id === editionId && t.traveler_id === setup?.me && !['cancelled', 'rejected'].includes(t.status))
    const participation = data?.participation?.participation_type
    const [purpose, setPurpose] = useState<TripPurpose>('meetings')
    const [depart, setDepart] = useState('')
    const [ret, setRet] = useState('')
    const [city, setCity] = useState('')
    const [airport, setAirport] = useState('')
    const [touched, setTouched] = useState(false)

    const moveIn = data?.deadlines.find((d: any) => d.deadline_type === 'move_in')?.due_date ?? null
    const moveOut = data?.deadlines.find((d: any) => d.deadline_type === 'move_out')?.due_date ?? null
    useEffect(() => { if (participation === 'exhibitor' || participation === 'sponsor') setPurpose((p) => (p === 'meetings' ? 'booth' : p)) }, [participation])
    useEffect(() => {
        if (!data || touched) return
        const s = suggestedDates(data.edition, purpose, moveIn, moveOut)
        setDepart(s?.depart ?? ''); setRet(s?.return ?? '')
    }, [data, purpose, moveIn, moveOut, touched])
    useEffect(() => { setCity((c) => c || me?.home_city || ''); setAirport((a) => a || me?.home_airport || '') }, [me?.home_city, me?.home_airport])

    const create = useTripMutation(() => {
        if (depart && ret && ret < depart) throw new Error('The return date is before the departure date.')
        return createTrip({ edition_id: editionId, purpose, depart_on: depart || null, return_on: ret || null, origin_city: city.trim() || null, origin_airport: airport.trim().toUpperCase() || null })
    }, 'Trip started')

    if (isLoading) return <p className="text-sm text-muted-foreground">Loading the event…</p>
    if (error || !data) return <p role="alert" className="text-sm text-red-600">This event could not be loaded.</p>
    if (existing) {
        return (
            <div className="space-y-3 rounded-2xl border border-border bg-card p-5 text-sm">
                <p>You already have a trip for <strong>{data.edition.name}</strong>.</p>
                <Button asChild><Link href={`/trips/${existing.id}`}>Open it</Link></Button>
            </div>
        )
    }
    return (
        <form className="space-y-5 rounded-2xl border border-border bg-card p-5" onSubmit={(e) => { e.preventDefault(); create.mutate(undefined, { onSuccess: (id) => router.push(`/trips/${id}`) }) }}>
            <div>
                <h2 className="text-lg font-semibold">{data.edition.name}</h2>
                <p className="text-sm text-muted-foreground">{editionDateLabel(data.edition)} · {editionLocationLabel(data.edition)}{data.edition.venue ? ` · ${data.edition.venue}` : ''}</p>
            </div>
            <div className="space-y-1.5">
                <Label htmlFor="purpose">Why are you going?</Label>
                <select id="purpose" className={SELECT} value={purpose} onChange={(e) => setPurpose(e.target.value as TripPurpose)}>
                    {Object.entries(PURPOSE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
                <p className="text-xs text-muted-foreground">Used to suggest the right pass and travel dates.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5"><Label htmlFor="depart">Leave on</Label><Input id="depart" type="date" value={depart} onChange={(e) => { setTouched(true); setDepart(e.target.value) }} /></div>
                <div className="space-y-1.5"><Label htmlFor="return">Return on</Label><Input id="return" type="date" value={ret} min={depart || undefined} onChange={(e) => { setTouched(true); setRet(e.target.value) }} /></div>
            </div>
            {data.edition.date_precision !== 'exact' && <p className="text-xs text-amber-700 dark:text-amber-300">The exact event dates are not known yet; you can fill in travel dates later.</p>}
            <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5"><Label htmlFor="city">Flying from (city)</Label><Input id="city" value={city} onChange={(e) => setCity(e.target.value)} placeholder="Dallas" /></div>
                <div className="space-y-1.5"><Label htmlFor="airport">Airport code</Label><Input id="airport" maxLength={3} value={airport} onChange={(e) => setAirport(e.target.value.toUpperCase())} placeholder="DFW" /></div>
            </div>
            <Button type="submit" disabled={create.isPending}>{create.isPending ? 'Starting…' : 'Start planning'}</Button>
        </form>
    )
}

export default function NewTripPage() {
    const params = useSearchParams()
    const edition = params.get('edition')
    return (
        <div className="mx-auto max-w-2xl space-y-6 px-4 py-6 sm:px-8">
            <Link href="/trips" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" />Trips</Link>
            <h1 className="text-2xl font-semibold">New trip</h1>
            {edition ? <NewTripForm editionId={edition} /> : <EditionPicker />}
        </div>
    )
}
