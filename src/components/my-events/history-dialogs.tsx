'use client'

import { useState } from 'react'
import { useSaveAttendee, useSaveReview, useSaveStay } from '@/hooks/useMyEvents'
import { useEditionHotels, useTravelSetup } from '@/hooks/useTrips'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { formatMinor, fromMinor, nightsBetween, toMinor } from '@/lib/trips/plan'
import {
    ATTENDEE_STATUS_LABELS,
    GO_AGAIN_LABELS,
    ROLE_LABELS,
    type Attendee,
    type AttendeeRole,
    type AttendeeStatus,
    type GoAgain,
    type Review,
    type Stay,
} from '@/lib/my-events/history'

const blank = (value: string) => (value.trim() ? value.trim() : null)
const NONE = 'none'
const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'SGD', 'CNY', 'JPY', 'AUD']

function Field({ label, children, hint, error }: { label: string; children: React.ReactNode; hint?: string; error?: string | false }) {
    return (
        <div className="space-y-1.5">
            <Label className="text-xs font-medium text-muted-foreground">{label}</Label>
            {children}
            {error ? <p className="text-xs text-red-600">{error}</p> : hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
        </div>
    )
}

/** A whole number of 0 or more, or empty for "not known". */
function count(text: string): { value: number | null; invalid: boolean } {
    if (text.trim() === '') return { value: null, invalid: false }
    const value = Number(text)
    return { value, invalid: !Number.isInteger(value) || value < 0 || value > 1_000_000 }
}
/** An amount, or empty for "not known". */
function amount(text: string): { value: number | null; invalid: boolean } {
    if (text.trim() === '') return { value: null, invalid: false }
    const value = toMinor(text)
    return { value, invalid: value === null }
}

type DialogProps = { open: boolean; onOpenChange: (open: boolean) => void }

export function AttendeeDialog({ open, onOpenChange, participationId, attendee, past }: DialogProps & { participationId: string; attendee: Attendee | null; past: boolean }) {
    const save = useSaveAttendee()
    const { data: setup } = useTravelSetup()
    const [form, setForm] = useState(() => ({
        name: attendee?.name ?? '',
        user_id: attendee?.user_id ?? NONE,
        role: attendee?.role ?? 'attendee' as AttendeeRole,
        status: attendee?.status ?? (past ? 'attended' : 'planned') as AttendeeStatus,
        notes: attendee?.notes ?? '',
    }))
    const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }))
    const members = setup?.members ?? []
    const nameInvalid = !form.name.trim()

    const submit = (e: React.FormEvent) => {
        e.preventDefault()
        if (nameInvalid) return
        save.mutate({
            participationId,
            attendeeId: attendee?.id ?? null,
            input: { name: form.name.trim(), user_id: form.user_id === NONE ? null : form.user_id, role: form.role, status: form.status, notes: blank(form.notes) },
        }, { onSuccess: () => onOpenChange(false) })
    }

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-lg">
                <form onSubmit={submit} className="space-y-4">
                    <DialogHeader>
                        <DialogTitle>{attendee ? 'Edit person' : 'Add a person'}</DialogTitle>
                        <DialogDescription>Who went, or plans to go, for your company. People who have left can be entered by name only.</DialogDescription>
                    </DialogHeader>
                    <Field label="Team member (optional)" hint="Choosing someone fills in their name.">
                        <Select value={form.user_id} onValueChange={(v) => set({ user_id: v, name: v === NONE ? form.name : members.find((m) => m.user_id === v)?.name ?? form.name })}>
                            <SelectTrigger aria-label="Team member"><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectItem value={NONE}>Not a current member</SelectItem>
                                {members.map((m) => <SelectItem key={m.user_id} value={m.user_id}>{m.name}</SelectItem>)}
                            </SelectContent>
                        </Select>
                    </Field>
                    <Field label="Name"><Input value={form.name} onChange={(e) => set({ name: e.target.value })} maxLength={200} aria-label="Name" autoFocus={!attendee} /></Field>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="Role">
                            <Select value={form.role} onValueChange={(v) => set({ role: v as AttendeeRole })}>
                                <SelectTrigger aria-label="Role"><SelectValue /></SelectTrigger>
                                <SelectContent>{Object.entries(ROLE_LABELS).map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
                            </Select>
                        </Field>
                        <Field label="Status">
                            <Select value={form.status} onValueChange={(v) => set({ status: v as AttendeeStatus })}>
                                <SelectTrigger aria-label="Status"><SelectValue /></SelectTrigger>
                                <SelectContent>{Object.entries(ATTENDEE_STATUS_LABELS).map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
                            </Select>
                        </Field>
                    </div>
                    <Field label="Notes"><Textarea value={form.notes} onChange={(e) => set({ notes: e.target.value })} rows={2} maxLength={2000} /></Field>
                    {attendee?.is_demo && <p className="text-xs text-amber-700 dark:text-amber-300">This is demo data. Saving turns it into a real record.</p>}
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
                        <Button type="submit" disabled={save.isPending || nameInvalid}>{save.isPending ? 'Saving…' : 'Save'}</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}

export function StayDialog({ open, onOpenChange, attendee, stay, editionId }: DialogProps & { attendee: Attendee; stay: Stay | null; editionId: string }) {
    const save = useSaveStay()
    const { data: hotels } = useEditionHotels(editionId)
    const [form, setForm] = useState(() => ({
        hotel_name: stay?.hotel_name ?? '',
        check_in: stay?.check_in ?? '',
        check_out: stay?.check_out ?? '',
        occupants: String(stay?.occupants ?? 1),
        nightly: fromMinor(stay?.nightly_rate_minor),
        total: fromMinor(stay?.total_minor),
        currency: stay?.currency ?? 'USD',
        confirmation_number: stay?.confirmation_number ?? '',
        notes: stay?.notes ?? '',
    }))
    const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }))
    const nightly = amount(form.nightly)
    const total = amount(form.total)
    const occupants = Number(form.occupants)
    const occupantsInvalid = !Number.isInteger(occupants) || occupants < 1 || occupants > 6
    const datesInvalid = !!form.check_in && !!form.check_out && form.check_out <= form.check_in
    const nights = form.check_in && form.check_out && !datesInvalid ? nightsBetween(form.check_in, form.check_out) : null
    const suggested = nights && nightly.value !== null && !nightly.invalid ? nightly.value * nights : null
    const invalid = !form.hotel_name.trim() || nightly.invalid || total.invalid || occupantsInvalid || datesInvalid
    const official = (hotels ?? []).find((h) => h.name.trim().toLowerCase() === form.hotel_name.trim().toLowerCase())

    const submit = (e: React.FormEvent) => {
        e.preventDefault()
        if (invalid) return
        save.mutate({
            attendeeId: attendee.id,
            stayId: stay?.id ?? null,
            input: {
                hotel_name: form.hotel_name.trim(),
                edition_hotel_id: official?.id ?? null,
                check_in: form.check_in || null,
                check_out: form.check_out || null,
                occupants,
                nightly_rate_minor: nightly.value,
                total_minor: total.value,
                currency: form.currency,
                confirmation_number: blank(form.confirmation_number),
                notes: blank(form.notes),
            },
        }, { onSuccess: () => onOpenChange(false) })
    }

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
                <form onSubmit={submit} className="space-y-4">
                    <DialogHeader>
                        <DialogTitle>{stay ? 'Edit stay' : 'Add a stay'}</DialogTitle>
                        <DialogDescription>Where {attendee.name} stayed. Leave an amount empty when it is not known.</DialogDescription>
                    </DialogHeader>
                    <Field label="Hotel" hint={official ? 'One of the event’s official hotels.' : undefined}>
                        <Input value={form.hotel_name} onChange={(e) => set({ hotel_name: e.target.value })} maxLength={200} list="official-hotels" aria-label="Hotel" autoFocus={!stay} />
                        <datalist id="official-hotels">{(hotels ?? []).map((h) => <option key={h.id} value={h.name} />)}</datalist>
                    </Field>
                    <div className="grid gap-3 sm:grid-cols-3">
                        <Field label="Check-in"><Input type="date" value={form.check_in} onChange={(e) => set({ check_in: e.target.value })} aria-label="Check-in" /></Field>
                        <Field label="Check-out" error={datesInvalid && 'Must be after check-in.'}><Input type="date" value={form.check_out} onChange={(e) => set({ check_out: e.target.value })} aria-label="Check-out" aria-invalid={datesInvalid} /></Field>
                        <Field label="People in the room" error={occupantsInvalid && '1 to 6.'}><Input inputMode="numeric" value={form.occupants} onChange={(e) => set({ occupants: e.target.value })} maxLength={1} aria-label="People in the room" /></Field>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-3">
                        <Field label="Rate per night" error={nightly.invalid && 'Like 189 or 189.50.'}><Input inputMode="decimal" value={form.nightly} onChange={(e) => set({ nightly: e.target.value })} aria-label="Rate per night" /></Field>
                        <Field label="Total paid" error={total.invalid && 'Like 756 or 756.40.'}><Input inputMode="decimal" value={form.total} onChange={(e) => set({ total: e.target.value })} aria-label="Total paid" /></Field>
                        <Field label="Currency">
                            <Select value={form.currency} onValueChange={(v) => set({ currency: v })}>
                                <SelectTrigger aria-label="Currency"><SelectValue /></SelectTrigger>
                                <SelectContent>{CURRENCIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                            </Select>
                        </Field>
                    </div>
                    {suggested !== null && form.total.trim() === '' && (
                        <p className="text-xs text-muted-foreground">
                            {nights} nights at this rate is {formatMinor(suggested, form.currency)} before taxes and fees.{' '}
                            <button type="button" className="font-medium text-indigo-700 underline dark:text-indigo-300" onClick={() => set({ total: fromMinor(suggested) })}>Use as total</button>
                        </p>
                    )}
                    <Field label="Confirmation number"><Input value={form.confirmation_number} onChange={(e) => set({ confirmation_number: e.target.value })} maxLength={100} /></Field>
                    <Field label="Notes"><Textarea value={form.notes} onChange={(e) => set({ notes: e.target.value })} rows={2} maxLength={2000} /></Field>
                    {stay?.is_demo && <p className="text-xs text-amber-700 dark:text-amber-300">This is demo data. Saving turns it into a real record.</p>}
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
                        <Button type="submit" disabled={save.isPending || invalid}>{save.isPending ? 'Saving…' : 'Save stay'}</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}

export function ReviewDialog({ open, onOpenChange, participationId, review, editionName }: DialogProps & { participationId: string; review: Review | null; editionName: string }) {
    const save = useSaveReview()
    const [form, setForm] = useState(() => ({
        rating: review?.rating ? String(review.rating) : NONE,
        go_again: review?.go_again ?? NONE,
        leads: review?.leads_captured?.toString() ?? '',
        meetings: review?.meetings_held?.toString() ?? '',
        pipeline: fromMinor(review?.pipeline_minor),
        currency: review?.currency ?? 'USD',
        went_well: review?.went_well ?? '',
        to_improve: review?.to_improve ?? '',
        summary: review?.summary ?? '',
    }))
    const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }))
    const leads = count(form.leads)
    const meetings = count(form.meetings)
    const pipeline = amount(form.pipeline)
    const invalid = leads.invalid || meetings.invalid || pipeline.invalid

    const submit = (e: React.FormEvent) => {
        e.preventDefault()
        if (invalid) return
        save.mutate({
            participationId,
            reviewId: review?.id ?? null,
            input: {
                rating: form.rating === NONE ? null : Number(form.rating),
                go_again: form.go_again === NONE ? null : form.go_again as GoAgain,
                leads_captured: leads.value,
                meetings_held: meetings.value,
                pipeline_minor: pipeline.value,
                currency: form.currency,
                went_well: blank(form.went_well),
                to_improve: blank(form.to_improve),
                summary: blank(form.summary),
            },
        }, { onSuccess: () => onOpenChange(false) })
    }

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
                <form onSubmit={submit} className="space-y-4">
                    <DialogHeader>
                        <DialogTitle>{review ? 'Edit review' : 'Write the review'}</DialogTitle>
                        <DialogDescription>What {editionName} was worth. This is shown first when next year&apos;s edition is being decided.</DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="Worth it?">
                            <Select value={form.rating} onValueChange={(v) => set({ rating: v })}>
                                <SelectTrigger aria-label="Rating"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value={NONE}>Not rated</SelectItem>
                                    {[5, 4, 3, 2, 1].map((n) => <SelectItem key={n} value={String(n)}>{n} of 5</SelectItem>)}
                                </SelectContent>
                            </Select>
                        </Field>
                        <Field label="Next year">
                            <Select value={form.go_again} onValueChange={(v) => set({ go_again: v as GoAgain | typeof NONE })}>
                                <SelectTrigger aria-label="Next year"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value={NONE}>Not decided</SelectItem>
                                    {Object.entries(GO_AGAIN_LABELS).map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}
                                </SelectContent>
                            </Select>
                        </Field>
                        <Field label="Leads captured" error={leads.invalid && 'A whole number.'}><Input inputMode="numeric" value={form.leads} onChange={(e) => set({ leads: e.target.value })} aria-label="Leads captured" /></Field>
                        <Field label="Meetings held" error={meetings.invalid && 'A whole number.'}><Input inputMode="numeric" value={form.meetings} onChange={(e) => set({ meetings: e.target.value })} aria-label="Meetings held" /></Field>
                        <Field label="Pipeline created" error={pipeline.invalid && 'Like 250000.'}><Input inputMode="decimal" value={form.pipeline} onChange={(e) => set({ pipeline: e.target.value })} aria-label="Pipeline created" /></Field>
                        <Field label="Currency">
                            <Select value={form.currency} onValueChange={(v) => set({ currency: v })}>
                                <SelectTrigger aria-label="Currency"><SelectValue /></SelectTrigger>
                                <SelectContent>{CURRENCIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                            </Select>
                        </Field>
                    </div>
                    <Field label="What went well"><Textarea value={form.went_well} onChange={(e) => set({ went_well: e.target.value })} rows={3} maxLength={4000} /></Field>
                    <Field label="What to do differently"><Textarea value={form.to_improve} onChange={(e) => set({ to_improve: e.target.value })} rows={3} maxLength={4000} /></Field>
                    <Field label="Summary"><Textarea value={form.summary} onChange={(e) => set({ summary: e.target.value })} rows={2} maxLength={4000} /></Field>
                    {review?.is_demo && <p className="text-xs text-amber-700 dark:text-amber-300">This is demo data. Saving turns it into a real record.</p>}
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
                        <Button type="submit" disabled={save.isPending || invalid}>{save.isPending ? 'Saving…' : 'Save review'}</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}
