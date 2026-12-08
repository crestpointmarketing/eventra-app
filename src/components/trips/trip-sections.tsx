'use client'

import { useEffect, useMemo, useState } from 'react'
import { BedDouble, ExternalLink, Plane, Plus, Ticket, Trash2, UtensilsCrossed } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useTripMutation } from '@/hooks/useTrips'
import { deleteItem, saveItem, updateTrip, type EditionHotel, type ItemInput, type Trip, type TripItem } from '@/lib/api/trips'
import type { AtlasDetail } from '@/lib/api/atlas'
import { formatDateOnly, localDateKey } from '@/lib/date-only'
import {
    PURPOSE_LABELS, dateWindowIssue, flightSearchUrl, formatMinor, fromMinor, hotelSearchUrl, hotelShare, nearestAirports, nightsBetween,
    passesFromBenefits, suggestTicket, suggestedDates, ticketAccess, ticketRestricted, toMinor, tripDays,
    type TicketOption, type TravelPolicy, type TripPurpose,
} from '@/lib/trips/plan'

const SELECT = 'h-10 w-full rounded-lg border border-input bg-card px-3 text-sm'

function Card({ id, title, icon, children, action }: { id: string; title: string; icon: React.ReactNode; children: React.ReactNode; action?: React.ReactNode }) {
    return (
        <section aria-labelledby={id} className="space-y-4 rounded-2xl border border-border bg-card p-5">
            <div className="flex items-center justify-between gap-3">
                <h2 id={id} className="flex items-center gap-2 text-base font-semibold">{icon}{title}</h2>
                {action}
            </div>
            {children}
        </section>
    )
}

/** A dollar amount field that keeps what the person typed until it is valid. */
function MoneyInput({ id, value, onChange, placeholder }: { id: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
    return <Input id={id} inputMode="decimal" placeholder={placeholder ?? '0.00'} value={value} onChange={(e) => onChange(e.target.value)} />
}
function requireMoney(text: string, what: string) {
    const v = toMinor(text)
    if (v === null) throw new Error(`Enter the ${what} in dollars, like 189 or 189.50.`)
    return v
}

// ------------------------------------------------------------- basics ---

export function TripBasics({ trip, detail, policy }: { trip: Trip; detail: AtlasDetail; policy: TravelPolicy }) {
    const [form, setForm] = useState({ purpose: trip.purpose, depart: trip.depart_on ?? '', ret: trip.return_on ?? '', city: trip.origin_city ?? '', airport: trip.origin_airport ?? '', reason: trip.date_reason ?? '' })
    useEffect(() => setForm({ purpose: trip.purpose, depart: trip.depart_on ?? '', ret: trip.return_on ?? '', city: trip.origin_city ?? '', airport: trip.origin_airport ?? '', reason: trip.date_reason ?? '' }), [trip.purpose, trip.depart_on, trip.return_on, trip.origin_city, trip.origin_airport, trip.date_reason])
    const moveIn = detail.deadlines.find((d) => d.deadline_type === 'move_in')?.due_date ?? null
    const moveOut = detail.deadlines.find((d) => d.deadline_type === 'move_out')?.due_date ?? null
    const suggestion = suggestedDates(detail.edition, form.purpose, moveIn, moveOut)
    const issue = dateWindowIssue(detail.edition, form.depart || null, form.ret || null, policy.flexible_days)
    const save = useTripMutation(() => updateTrip(trip.id, {
        purpose: form.purpose, depart_on: form.depart || null, return_on: form.ret || null,
        origin_city: form.city.trim() || null, origin_airport: form.airport.trim() || null, date_reason: form.reason.trim() || null,
    }), 'Trip details saved')
    const dirty = form.purpose !== trip.purpose || form.depart !== (trip.depart_on ?? '') || form.ret !== (trip.return_on ?? '') || form.city !== (trip.origin_city ?? '')
        || form.airport !== (trip.origin_airport ?? '') || form.reason !== (trip.date_reason ?? '')
    return (
        <Card id="trip-basics" title="Purpose and dates" icon={<Plane className="h-4 w-4 text-muted-foreground" aria-hidden="true" />}>
            <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined) }}>
                <div className="space-y-1.5">
                    <Label htmlFor="b-purpose">Why are you going?</Label>
                    <select id="b-purpose" className={SELECT} value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value as TripPurpose })}>
                        {Object.entries(PURPOSE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5"><Label htmlFor="b-depart">Leave on</Label><Input id="b-depart" type="date" value={form.depart} onChange={(e) => setForm({ ...form, depart: e.target.value })} /></div>
                    <div className="space-y-1.5"><Label htmlFor="b-return">Return on</Label><Input id="b-return" type="date" min={form.depart || undefined} value={form.ret} onChange={(e) => setForm({ ...form, ret: e.target.value })} /></div>
                </div>
                {suggestion && (suggestion.depart !== form.depart || suggestion.return !== form.ret) && (
                    <p className="text-xs text-muted-foreground">
                        Suggested: {formatDateOnly(suggestion.depart)} – {formatDateOnly(suggestion.return)}{form.purpose === 'booth' && moveIn ? ' (from move-in day)' : ' (the day before opening to the day after closing)'}.{' '}
                        <button type="button" className="font-medium text-indigo-700 hover:underline dark:text-indigo-300" onClick={() => setForm({ ...form, depart: suggestion.depart, ret: suggestion.return })}>Use these dates</button>
                    </p>
                )}
                {issue && (
                    <div className="space-y-1.5">
                        <p className="text-xs text-amber-700 dark:text-amber-300">{issue}</p>
                        <Label htmlFor="b-reason">Reason for the dates</Label>
                        <Input id="b-reason" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Pre-show customer workshop on the 30th" />
                    </div>
                )}
                <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5"><Label htmlFor="b-city">Flying from (city)</Label><Input id="b-city" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></div>
                    <div className="space-y-1.5"><Label htmlFor="b-airport">Airport code</Label><Input id="b-airport" maxLength={3} value={form.airport} onChange={(e) => setForm({ ...form, airport: e.target.value.toUpperCase() })} /></div>
                </div>
                <Button type="submit" variant={dirty ? 'default' : 'outline'} disabled={!dirty || save.isPending}>{save.isPending ? 'Saving…' : dirty ? 'Save purpose and dates' : 'Saved'}</Button>
            </form>
        </Card>
    )
}

// --------------------------------------------------------------- pass ---

export function PassSection({ trip, detail }: { trip: Trip; detail: AtlasDetail }) {
    const current = trip.items.find((i) => i.kind === 'ticket')
    const tickets: TicketOption[] = detail.tickets.map((t) => ({ id: t.id, name: t.name, price: t.price === null ? null : Number(t.price), currency: t.currency, includes: t.includes, sales_end: t.sales_end }))
    const participation = detail.participation
    const pkg = participation?.package_name ? detail.packages.find((p) => p.name.trim().toLowerCase() === participation.package_name!.trim().toLowerCase()) : null
    const included = ['exhibitor', 'sponsor'].includes(participation?.participation_type ?? '') && pkg ? passesFromBenefits(pkg.benefits ?? []) : 0
    const today = localDateKey()
    const suggestion = suggestTicket(tickets, trip.purpose, included, today)
    const [custom, setCustom] = useState({ name: '', price: '' })
    const save = useTripMutation((input: ItemInput) => saveItem(trip.id, current?.id ?? null, input), 'Pass chosen')
    const choose = (t: TicketOption) => {
        if (t.price === null) { setCustom({ name: t.name, price: '' }); return }
        save.mutate({ kind: 'ticket', label: t.name, ticket_type_id: t.id, amount_minor: Math.round(t.price * 100), quantity: 1, uses_included_pass: false, details: { includes: t.includes } })
    }
    return (
        <Card id="trip-pass" title="Event pass" icon={<Ticket className="h-4 w-4 text-muted-foreground" aria-hidden="true" />}>
            {current && <p className="rounded-lg bg-muted/50 p-3 text-sm">Chosen: <strong>{current.label}</strong> · {current.uses_included_pass ? 'included with our package' : formatMinor(current.amount_minor, trip.currency)}</p>}
            <p className="text-sm text-muted-foreground"><span className="font-medium text-foreground">Suggested:</span> {suggestion.reason}</p>
            {included > 0 && (
                <button type="button" disabled={save.isPending} onClick={() => save.mutate({ kind: 'ticket', label: `Staff pass included with ${pkg!.name}`, amount_minor: 0, uses_included_pass: true, ticket_type_id: null, quantity: 1, details: {} })}
                    className={`w-full rounded-xl border p-3 text-left text-sm hover:bg-muted/30 ${suggestion.useIncludedPass ? 'border-indigo-500 ring-1 ring-indigo-500' : 'border-border'}`}>
                    <span className="font-medium">Use an included staff pass</span>
                    <span className="block text-xs text-muted-foreground">{pkg!.name} includes {included} pass{included === 1 ? '' : 'es'} · no cost on this trip</span>
                </button>
            )}
            {tickets.length > 0 && (
                <ul className="space-y-2">
                    {tickets.map((t) => {
                        const restricted = ticketRestricted(t)
                        const expired = !!t.sales_end && t.sales_end < today
                        const access = ticketAccess(t)
                        return (
                            <li key={t.id}>
                                <button type="button" disabled={save.isPending || expired} onClick={() => choose(t)}
                                    className={`w-full rounded-xl border p-3 text-left text-sm transition-colors hover:bg-muted/30 disabled:cursor-not-allowed disabled:opacity-50 ${suggestion.ticketId === t.id ? 'border-indigo-500 ring-1 ring-indigo-500' : current?.ticket_type_id === t.id ? 'border-emerald-500' : 'border-border'}`}>
                                    <span className="flex flex-wrap items-baseline justify-between gap-2">
                                        <span className="font-medium">{t.name}{suggestion.ticketId === t.id && <span className="ml-2 text-xs font-normal text-indigo-700 dark:text-indigo-300">Suggested</span>}</span>
                                        <span className="font-semibold">{t.price !== null ? formatMinor(Math.round(t.price * 100), t.currency ?? 'USD') : 'Price not listed'}</span>
                                    </span>
                                    <span className="block text-xs text-muted-foreground">
                                        {[access === 'full' ? 'Full conference access' : access === 'expo' ? 'Exhibit hall / networking' : access === 'premium' ? 'Premium / VIP' : null,
                                            restricted ? 'Limited to some attendees' : null, t.sales_end ? `${expired ? 'Ended' : 'Price ends'} ${formatDateOnly(t.sales_end)}` : null].filter(Boolean).join(' · ')}
                                    </span>
                                    {t.includes && <span className="mt-1 block text-xs text-muted-foreground">{t.includes}</span>}
                                </button>
                            </li>
                        )
                    })}
                </ul>
            )}
            <form className="grid gap-3 md:grid-cols-[minmax(0,1fr)_140px_auto] md:items-end" onSubmit={(e) => {
                e.preventDefault()
                save.mutate({ kind: 'ticket', label: custom.name.trim(), amount_minor: requireMoney(custom.price, 'pass price'), ticket_type_id: null, uses_included_pass: false, quantity: 1, details: {} }, { onSuccess: () => setCustom({ name: '', price: '' }) })
            }}>
                <div className="space-y-1.5"><Label htmlFor="p-name">{tickets.length ? 'Or another pass' : 'Pass name'}</Label><Input id="p-name" required value={custom.name} onChange={(e) => setCustom({ ...custom, name: e.target.value })} placeholder="Full conference pass" /></div>
                <div className="space-y-1.5"><Label htmlFor="p-price">Price (USD)</Label><MoneyInput id="p-price" value={custom.price} onChange={(v) => setCustom({ ...custom, price: v })} /></div>
                <Button type="submit" variant="outline" disabled={save.isPending}>Use this pass</Button>
            </form>
        </Card>
    )
}

// ------------------------------------------------------------- flight ---

export function FlightSection({ trip, detail }: { trip: Trip; detail: AtlasDetail }) {
    const current = trip.items.find((i) => i.kind === 'flight')
    const airports = nearestAirports(detail.edition.city)
    const d = current?.details ?? {}
    const [form, setForm] = useState({ to: String(d.to ?? airports[0] ?? ''), airline: String(d.airline ?? ''), outbound: String(d.outbound ?? ''), inbound: String(d.inbound ?? ''), price: fromMinor(current?.amount_minor) })
    const from = trip.origin_airport ?? ''
    const link = from && form.to && trip.depart_on && trip.return_on ? flightSearchUrl(from, form.to, trip.depart_on, trip.return_on) : null
    const start = detail.edition.date_precision === 'exact' ? detail.edition.start_date : null
    const save = useTripMutation(() => saveItem(trip.id, current?.id ?? null, {
        kind: 'flight', label: `Round trip ${[from || trip.origin_city, form.to].filter(Boolean).join('–') || ''}`.trim(),
        amount_minor: requireMoney(form.price, 'ticket price'), quantity: 1,
        details: { from: from || null, to: form.to.trim().toUpperCase() || null, airline: form.airline.trim() || null, outbound: form.outbound.trim() || null, inbound: form.inbound.trim() || null },
    }), 'Flight saved')
    const remove = useTripMutation((id: string) => deleteItem(id), 'Flight removed')
    return (
        <Card id="trip-flight" title="Flights" icon={<Plane className="h-4 w-4 text-muted-foreground" aria-hidden="true" />}
            action={current && <Button size="sm" variant="ghost" disabled={remove.isPending} onClick={() => remove.mutate(current.id)}><Trash2 className="mr-1 h-3.5 w-3.5" />Remove</Button>}>
            <div className="space-y-1 text-sm">
                {trip.depart_on && trip.return_on ? (
                    <p>Fly out on <strong>{formatDateOnly(trip.depart_on)}</strong>{start && trip.depart_on < start ? `, arriving before ${formatDateOnly(start)} so you are there for the opening` : ''}; fly home on <strong>{formatDateOnly(trip.return_on)}</strong>.</p>
                ) : <p className="text-muted-foreground">Set your travel dates first to get flight suggestions.</p>}
                {airports.length > 0 && <p className="text-xs text-muted-foreground">Airports near {detail.edition.city}: {airports.join(', ')} (please check).</p>}
                {!from && <p className="text-xs text-amber-700 dark:text-amber-300">Add your departure airport above to search flights.</p>}
                {link && <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-indigo-700 hover:underline dark:text-indigo-300">Search {from} → {form.to} on Google Flights<ExternalLink className="h-3.5 w-3.5" /></a>}
            </div>
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined) }}>
                <div className="grid gap-3 md:grid-cols-3">
                    <div className="space-y-1.5"><Label htmlFor="f-to">Destination airport</Label><Input id="f-to" maxLength={3} value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value.toUpperCase() })} /></div>
                    <div className="space-y-1.5"><Label htmlFor="f-airline">Airline</Label><Input id="f-airline" value={form.airline} onChange={(e) => setForm({ ...form, airline: e.target.value })} placeholder="American" /></div>
                    <div className="space-y-1.5"><Label htmlFor="f-price">Round-trip fare (USD)</Label><MoneyInput id="f-price" value={form.price} onChange={(v) => setForm({ ...form, price: v })} /></div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5"><Label htmlFor="f-out">Outbound flight</Label><Input id="f-out" value={form.outbound} onChange={(e) => setForm({ ...form, outbound: e.target.value })} placeholder="AA 1234, 8/1 10:05 → 11:20" /></div>
                    <div className="space-y-1.5"><Label htmlFor="f-in">Return flight</Label><Input id="f-in" value={form.inbound} onChange={(e) => setForm({ ...form, inbound: e.target.value })} placeholder="AA 2345, 8/6 13:40 → 18:30" /></div>
                </div>
                <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : current ? 'Update flight' : 'Add flight'}</Button>
            </form>
        </Card>
    )
}

// -------------------------------------------------------------- hotel ---

export function HotelSection({ trip, detail, hotels, policy }: { trip: Trip; detail: AtlasDetail; hotels: EditionHotel[]; policy: TravelPolicy }) {
    const current = trip.items.find((i) => i.kind === 'hotel')
    const nightsFromDates = trip.depart_on && trip.return_on ? nightsBetween(trip.depart_on, trip.return_on) : 0
    const [form, setForm] = useState({
        name: current?.label ?? '', hotelId: current?.hotel_id ?? null as string | null, rate: fromMinor(current?.unit_minor),
        nights: String(current?.quantity ?? nightsFromDates), occupants: String(current?.occupants ?? 1), sharedWith: String(current?.details.shared_with ?? ''),
    })
    useEffect(() => { if (!current && nightsFromDates) setForm((f) => ({ ...f, nights: String(nightsFromDates) })) }, [current, nightsFromDates])
    const rate = toMinor(form.rate)
    const nights = Number(form.nights)
    const occupants = Number(form.occupants)
    const share = rate !== null && nights > 0 ? hotelShare(rate, nights, occupants) : null
    const cap = policy.hotel_nightly_cap_minor * Math.max(1, occupants)
    const place = detail.edition.venue_address || [detail.edition.venue, detail.edition.city].filter(Boolean).join(', ')
    const search = place && trip.depart_on && trip.return_on ? hotelSearchUrl(place, trip.depart_on, trip.return_on, cap, policy.currency) : null
    const save = useTripMutation(() => {
        if (!form.name.trim()) throw new Error('Enter the hotel name.')
        if (!(nights > 0)) throw new Error('Enter how many nights.')
        const unit = requireMoney(form.rate, 'nightly rate')
        return saveItem(trip.id, current?.id ?? null, {
            kind: 'hotel', label: form.name.trim(), hotel_id: form.hotelId, unit_minor: unit, quantity: nights, occupants,
            amount_minor: hotelShare(unit, nights, occupants), details: { shared_with: occupants > 1 ? form.sharedWith.trim() || null : null },
        })
    }, 'Hotel saved')
    const remove = useTripMutation((id: string) => deleteItem(id), 'Hotel removed')
    return (
        <Card id="trip-hotel" title="Accommodation" icon={<BedDouble className="h-4 w-4 text-muted-foreground" aria-hidden="true" />}
            action={current && <Button size="sm" variant="ghost" disabled={remove.isPending} onClick={() => remove.mutate(current.id)}><Trash2 className="mr-1 h-3.5 w-3.5" />Remove</Button>}>
            <p className="text-sm text-muted-foreground">Company limit: {formatMinor(policy.hotel_nightly_cap_minor, policy.currency)} per person per night. Sharing a room, the room may cost up to both people&apos;s limits together.</p>
            {hotels.length > 0 ? (
                <ul className="space-y-2">
                    {hotels.map((h) => {
                        const minor = h.nightly_rate !== null ? Math.round(h.nightly_rate * 100) : null
                        const over = minor !== null && minor > policy.hotel_nightly_cap_minor
                        return (
                            <li key={h.id}>
                                <button type="button" onClick={() => setForm({ ...form, name: h.name, hotelId: h.id, rate: minor !== null ? fromMinor(minor) : form.rate })}
                                    className={`w-full rounded-xl border p-3 text-left text-sm hover:bg-muted/30 ${form.hotelId === h.id ? 'border-indigo-500 ring-1 ring-indigo-500' : 'border-border'}`}>
                                    <span className="flex flex-wrap items-baseline justify-between gap-2"><span className="font-medium">{h.name} <span className="text-xs font-normal text-muted-foreground">Official hotel</span></span>
                                        <span className={over ? 'font-semibold text-amber-700 dark:text-amber-300' : 'font-semibold'}>{minor !== null ? `${formatMinor(minor, h.currency ?? 'USD')} / night` : 'Rate not listed'}</span></span>
                                    <span className="block text-xs text-muted-foreground">{[h.distance_note, h.booking_deadline && `event rate until ${formatDateOnly(h.booking_deadline)}`].filter(Boolean).join(' · ')}</span>
                                </button>
                                {h.booking_url && <a href={h.booking_url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-indigo-700 hover:underline dark:text-indigo-300">Event booking page<ExternalLink className="h-3 w-3" /></a>}
                            </li>
                        )
                    })}
                </ul>
            ) : <p className="text-sm text-muted-foreground">No official hotels are recorded for this event. Add them on the event&apos;s library page, or search below.</p>}
            {search && <a href={search} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-indigo-700 hover:underline dark:text-indigo-300">Find hotels near the venue within {formatMinor(cap, policy.currency)} a night<ExternalLink className="h-3.5 w-3.5" /></a>}
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined) }}>
                <div className="space-y-1.5"><Label htmlFor="h-name">Hotel</Label><Input id="h-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value, hotelId: null })} /></div>
                <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5"><Label htmlFor="h-rate">Room per night (USD)</Label><MoneyInput id="h-rate" value={form.rate} onChange={(v) => setForm({ ...form, rate: v })} /></div>
                    <div className="space-y-1.5"><Label htmlFor="h-nights">Nights</Label><Input id="h-nights" inputMode="numeric" value={form.nights} onChange={(e) => setForm({ ...form, nights: e.target.value })} /></div>
                </div>
                <div className="grid gap-3 sm:grid-cols-[160px_1fr]">
                    <div className="space-y-1.5">
                        <Label htmlFor="h-occupants">People in the room</Label>
                        <select id="h-occupants" className={SELECT} value={form.occupants} onChange={(e) => setForm({ ...form, occupants: e.target.value })}><option value="1">Just me</option><option value="2">2, shared</option><option value="3">3, shared</option></select>
                    </div>
                    {occupants > 1 && <div className="space-y-1.5"><Label htmlFor="h-shared">Sharing with</Label><Input id="h-shared" value={form.sharedWith} onChange={(e) => setForm({ ...form, sharedWith: e.target.value })} placeholder="Colleague's name" /></div>}
                </div>
                {share !== null && (
                    <p className="text-sm">
                        Your share: <strong>{formatMinor(share, policy.currency)}</strong>{occupants > 1 ? ` (room ${formatMinor(rate! * nights, policy.currency)} ÷ ${occupants})` : ''}.
                        {rate! > cap && <span className="text-amber-700 dark:text-amber-300"> Over the {formatMinor(cap, policy.currency)} limit; you will be asked for a reason.</span>}
                    </p>
                )}
                {occupants > 1 && <p className="text-xs text-muted-foreground">Each person sharing adds the same room to their own trip with their share, so the room is not counted twice.</p>}
                <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : current ? 'Update hotel' : 'Add hotel'}</Button>
            </form>
        </Card>
    )
}

// -------------------------------------------------------------- other ---

function OtherRow({ trip, item }: { trip: Trip; item: TripItem }) {
    const [label, setLabel] = useState(item.label)
    const [amount, setAmount] = useState(fromMinor(item.amount_minor))
    const save = useTripMutation(() => saveItem(trip.id, item.id, { kind: item.kind, label, amount_minor: requireMoney(amount, 'amount') }), 'Saved')
    const remove = useTripMutation(() => deleteItem(item.id), 'Removed')
    const dirty = label !== item.label || amount !== fromMinor(item.amount_minor)
    return (
        <li className="grid gap-2 md:grid-cols-[minmax(0,1fr)_130px_auto] md:items-center">
            <Input aria-label="What" value={label} onChange={(e) => setLabel(e.target.value)} />
            <MoneyInput id={`o-${item.id}`} value={amount} onChange={setAmount} />
            <div className="flex gap-1">
                <Button size="sm" variant={dirty ? 'default' : 'outline'} disabled={!dirty || save.isPending} onClick={() => save.mutate(undefined)}>Save</Button>
                <Button size="icon" variant="ghost" aria-label={`Remove ${item.label}`} disabled={remove.isPending} onClick={() => remove.mutate(undefined)}><Trash2 className="h-4 w-4" /></Button>
            </div>
        </li>
    )
}

export function OtherCostsSection({ trip, policy }: { trip: Trip; policy: TravelPolicy }) {
    const others = trip.items.filter((i) => ['ground', 'meals', 'other'].includes(i.kind))
    const days = trip.depart_on && trip.return_on ? tripDays(trip.depart_on, trip.return_on) : 0
    const hasMeals = others.some((i) => i.kind === 'meals')
    const [draft, setDraft] = useState({ kind: 'ground' as 'ground' | 'other' | 'meals', label: '', amount: '' })
    const add = useTripMutation((input: ItemInput) => saveItem(trip.id, null, input), 'Cost added')
    const groups = useMemo(() => (['ground', 'meals', 'other'] as const).map((k) => ({ kind: k, items: others.filter((i) => i.kind === k) })), [others])
    return (
        <Card id="trip-other" title="Transportation, meals and other costs" icon={<UtensilsCrossed className="h-4 w-4 text-muted-foreground" aria-hidden="true" />}>
            {!hasMeals && days > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/50 p-3 text-sm">
                    <span>Meals at the company standard: {formatMinor(policy.meal_daily_minor, policy.currency)} × {days} days = <strong>{formatMinor(policy.meal_daily_minor * days, policy.currency)}</strong></span>
                    <Button size="sm" variant="outline" disabled={add.isPending} onClick={() => add.mutate({ kind: 'meals', label: `Meals, ${days} days`, unit_minor: policy.meal_daily_minor, quantity: days, amount_minor: policy.meal_daily_minor * days })}>Add meals</Button>
                </div>
            )}
            {groups.map((g) => g.items.length > 0 && (
                <div key={g.kind} className="space-y-2">
                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{g.kind === 'ground' ? 'Local transportation' : g.kind === 'meals' ? 'Meals' : 'Other'}</p>
                    <ul className="space-y-2">{g.items.map((i) => <OtherRow key={i.id} trip={trip} item={i} />)}</ul>
                </div>
            ))}
            <form className="grid gap-2 md:grid-cols-[150px_minmax(0,1fr)_130px_auto] md:items-end" onSubmit={(e) => {
                e.preventDefault()
                add.mutate({ kind: draft.kind, label: draft.label.trim() || (draft.kind === 'ground' ? 'Local transportation' : draft.kind === 'meals' ? 'Meals' : 'Other'), amount_minor: requireMoney(draft.amount, 'amount') }, { onSuccess: () => setDraft({ ...draft, label: '', amount: '' }) })
            }}>
                <div className="space-y-1.5"><Label htmlFor="o-kind">Type</Label>
                    <select id="o-kind" className={SELECT} value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as typeof draft.kind })}><option value="ground">Transportation</option><option value="meals">Meals</option><option value="other">Other</option></select>
                </div>
                <div className="space-y-1.5"><Label htmlFor="o-label">What</Label><Input id="o-label" value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} placeholder="Taxi airport ↔ hotel" /></div>
                <div className="space-y-1.5"><Label htmlFor="o-amount">Amount (USD)</Label><MoneyInput id="o-amount" value={draft.amount} onChange={(v) => setDraft({ ...draft, amount: v })} /></div>
                <Button type="submit" variant="outline" disabled={add.isPending}><Plus className="mr-1 h-3.5 w-3.5" />Add</Button>
            </form>
        </Card>
    )
}
