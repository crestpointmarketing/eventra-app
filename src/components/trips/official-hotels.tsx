'use client'

import { useState } from 'react'
import { ExternalLink, Hotel, Pencil, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useEditionHotels, useTripMutation } from '@/hooks/useTrips'
import { useIsAdmin } from '@/hooks/useIsAdmin'
import { deleteEditionHotel, saveEditionHotel, type EditionHotel } from '@/lib/api/trips'
import { formatDateOnly } from '@/lib/date-only'
import { formatMoney, safeHttpUrl } from '@/lib/atlas/types'

function HotelDialog({ editionId, hotel, onClose }: { editionId: string; hotel: EditionHotel | null; onClose: () => void }) {
    const [form, setForm] = useState({
        name: hotel?.name ?? '', address: hotel?.address ?? '', distance_note: hotel?.distance_note ?? '',
        rate: hotel?.nightly_rate != null ? String(hotel.nightly_rate) : '', booking_url: hotel?.booking_url ?? '',
        booking_deadline: hotel?.booking_deadline ?? '', notes: hotel?.notes ?? '',
    })
    const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }))
    const save = useTripMutation(() => {
        const rate = form.rate.trim() ? Number(form.rate.replace(/[$,]/g, '')) : null
        if (rate !== null && (!Number.isFinite(rate) || rate < 0)) throw new Error('Enter the nightly rate as a number, like 189.')
        return saveEditionHotel(editionId, hotel?.id ?? null, {
            name: form.name.trim(), address: form.address.trim() || null, distance_note: form.distance_note.trim() || null,
            nightly_rate: rate, currency: rate !== null ? 'USD' : null, booking_url: form.booking_url.trim() || null,
            booking_deadline: form.booking_deadline || null, notes: form.notes.trim() || null,
        })
    }, hotel ? 'Hotel updated' : 'Hotel added')
    return (
        <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>{hotel ? 'Edit hotel' : 'Add an official hotel'}</DialogTitle>
                    <DialogDescription>A hotel the organizer lists for this event, usually with an event rate. Every company using Eventra sees it.</DialogDescription>
                </DialogHeader>
                <form id="hotel-form" className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined, { onSuccess: onClose }) }}>
                    <div className="space-y-1.5"><Label htmlFor="h-name">Hotel name</Label><Input id="h-name" required maxLength={200} value={form.name} onChange={set('name')} /></div>
                    <div className="space-y-1.5"><Label htmlFor="h-address">Address</Label><Input id="h-address" value={form.address} onChange={set('address')} /></div>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1.5"><Label htmlFor="h-rate">Event rate per night (USD)</Label><Input id="h-rate" inputMode="decimal" placeholder="Unknown" value={form.rate} onChange={set('rate')} /></div>
                        <div className="space-y-1.5"><Label htmlFor="h-deadline">Book by</Label><Input id="h-deadline" type="date" value={form.booking_deadline} onChange={set('booking_deadline')} /></div>
                    </div>
                    <div className="space-y-1.5"><Label htmlFor="h-distance">Distance to the venue</Label><Input id="h-distance" placeholder="Connected to the venue / 10 min walk" value={form.distance_note} onChange={set('distance_note')} /></div>
                    <div className="space-y-1.5"><Label htmlFor="h-url">Booking link</Label><Input id="h-url" type="url" placeholder="https://" value={form.booking_url} onChange={set('booking_url')} /></div>
                    <div className="space-y-1.5"><Label htmlFor="h-notes">Notes</Label><Textarea id="h-notes" rows={2} placeholder="Resort fee, taxes, minimum stay…" value={form.notes} onChange={set('notes')} /></div>
                </form>
                <DialogFooter>
                    <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
                    <Button type="submit" form="hotel-form" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save hotel'}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}

/** Official hotels for an edition, on the library page. Members add and edit; administrators remove. */
export function OfficialHotels({ editionId, hotelNotes }: { editionId: string; hotelNotes?: string | null }) {
    const { data: hotels, isLoading, error } = useEditionHotels(editionId)
    const { data: isAdmin } = useIsAdmin()
    const [editing, setEditing] = useState<EditionHotel | 'new' | null>(null)
    const remove = useTripMutation((id: string) => deleteEditionHotel(id), 'Hotel removed')
    return (
        <section aria-labelledby="official-hotels" className="space-y-3 rounded-2xl border border-border bg-card p-5">
            <div className="flex items-center justify-between gap-3">
                <h2 id="official-hotels" className="flex items-center gap-2 text-base font-semibold"><Hotel className="h-4 w-4 text-muted-foreground" aria-hidden="true" />Official hotels{hotels?.length ? <span className="text-sm font-normal text-muted-foreground">{hotels.length}</span> : null}</h2>
                <Button size="sm" variant="outline" onClick={() => setEditing('new')}><Plus className="mr-1 h-3.5 w-3.5" />Add hotel</Button>
            </div>
            {isLoading && <p className="text-sm text-muted-foreground">Loading hotels…</p>}
            {error && <p role="alert" className="text-sm text-red-600">Hotels could not be loaded.</p>}
            {hotels && hotels.length === 0 && (
                <p className="text-sm text-muted-foreground">
                    No official hotels recorded. {hotelNotes ? <>From the organizer: <q className="italic">{hotelNotes}</q></> : 'Add the room-block hotels from the organizer’s housing page so travelers can book at the event rate.'}
                </p>
            )}
            {hotels && hotels.length > 0 && (
                <ul className="space-y-2">
                    {hotels.map((h) => {
                        const href = safeHttpUrl(h.booking_url)
                        return (
                            <li key={h.id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-border p-3 text-sm">
                                <div className="min-w-0 space-y-0.5">
                                    <p className="font-medium">{h.name}</p>
                                    <p className="text-xs text-muted-foreground">{[h.address, h.distance_note].filter(Boolean).join(' · ')}</p>
                                    <p className="text-xs">
                                        {h.nightly_rate != null ? <span className="font-medium">{formatMoney(h.nightly_rate, h.currency ?? 'USD')} / night event rate</span> : <span className="text-muted-foreground">Rate not recorded</span>}
                                        {h.booking_deadline && <span className="text-muted-foreground"> · book by {formatDateOnly(h.booking_deadline)}</span>}
                                    </p>
                                    {h.notes && <p className="text-xs text-muted-foreground">{h.notes}</p>}
                                    {href && <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-indigo-700 hover:underline dark:text-indigo-300">Booking page<ExternalLink className="h-3 w-3" /></a>}
                                </div>
                                <div className="flex shrink-0 gap-1">
                                    <Button size="icon" variant="ghost" aria-label={`Edit ${h.name}`} onClick={() => setEditing(h)}><Pencil className="h-4 w-4" /></Button>
                                    {isAdmin && <Button size="icon" variant="ghost" aria-label={`Remove ${h.name}`} disabled={remove.isPending} onClick={() => { if (window.confirm(`Remove ${h.name} from this event?`)) remove.mutate(h.id) }}><Trash2 className="h-4 w-4" /></Button>}
                                </div>
                            </li>
                        )
                    })}
                </ul>
            )}
            {editing && <HotelDialog editionId={editionId} hotel={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
        </section>
    )
}
