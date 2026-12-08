'use client'

import { useState } from 'react'
import { useUpdateEdition, useUpdateSeries } from '@/hooks/useAtlas'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import {
    CATEGORY_LABELS,
    FORMAT_LABELS,
    FREQUENCY_LABELS,
    MODE_LABELS,
    STATUS_LABELS,
    safeHttpUrl,
    type AtlasEdition,
    type AtlasSeries,
    type AttendanceMode,
    type DatePrecision,
    type EditionStatus,
    type Frequency,
    type SeriesFormat,
} from '@/lib/atlas/types'
import type { EditionPatch, SeriesPatch } from '@/lib/api/atlas'

const UNSET = 'unset'
const blank = (v: string) => (v.trim() ? v.trim() : null)
const tri = (v: boolean | null) => (v === null ? UNSET : v ? 'yes' : 'no')
const fromTri = (v: string) => (v === UNSET ? null : v === 'yes')

function Field({ label, children, error }: { label: string; children: React.ReactNode; error?: string | null }) {
    return (
        <div className="space-y-1.5">
            <Label className="text-xs font-medium text-muted-foreground">{label}</Label>
            {children}
            {error && <p className="text-xs text-red-600">{error}</p>}
        </div>
    )
}

function Choice<T extends string>({ value, onChange, options, unsetLabel = 'Unknown' }: { value: T | null; onChange: (v: T | null) => void; options: Record<T, string>; unsetLabel?: string }) {
    return (
        <Select value={value ?? UNSET} onValueChange={(v) => onChange(v === UNSET ? null : v as T)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
                <SelectItem value={UNSET}>{unsetLabel}</SelectItem>
                {(Object.entries(options) as [T, string][]).map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}
            </SelectContent>
        </Select>
    )
}

/** Fields that differ from the original, so unchanged values are not rewritten or re-attributed. */
function diff<T extends Record<string, unknown>>(before: T, after: T): Partial<T> {
    const out: Partial<T> = {}
    for (const key of Object.keys(after) as (keyof T)[]) {
        if (JSON.stringify(before[key] ?? null) !== JSON.stringify(after[key] ?? null)) out[key] = after[key]
    }
    return out
}

export function EditionEditDialog({ open, onOpenChange, edition, series, editionCount }: {
    open: boolean
    onOpenChange: (open: boolean) => void
    edition: AtlasEdition
    series: AtlasSeries
    editionCount: number
}) {
    const updateEdition = useUpdateEdition()
    const updateSeries = useUpdateSeries()
    const [e, setE] = useState(() => ({
        date_precision: edition.date_precision,
        start_date: edition.start_date ?? '',
        end_date: edition.end_date ?? '',
        month: edition.start_date?.slice(0, 7) ?? '',
        city: edition.city ?? '',
        country: edition.country ?? '',
        venue: edition.venue ?? '',
        venue_address: edition.venue_address ?? '',
        attendance_mode: edition.attendance_mode,
        status: edition.status,
        accepts_exhibitors: tri(edition.accepts_exhibitors),
        accepts_sponsors: tri(edition.accepts_sponsors),
        edition_url: edition.edition_url ?? '',
        expo_hours: edition.expo_hours ?? '',
    }))
    const [s, setS] = useState(() => ({
        organizer: series.organizer ?? '',
        website_url: series.website_url ?? '',
        frequency: series.frequency,
        format: series.format,
        categories: series.categories,
        description: series.description ?? '',
    }))
    const setEdition = (patch: Partial<typeof e>) => setE((v) => ({ ...v, ...patch }))
    const setSeries = (patch: Partial<typeof s>) => setS((v) => ({ ...v, ...patch }))

    const dateError = e.date_precision === 'exact' && e.start_date && e.end_date && e.end_date < e.start_date ? 'The end date is before the start date.' : null
    const startMissing = e.date_precision === 'exact' && !e.start_date ? 'Enter the start date, or set the dates to TBA.' : e.date_precision === 'month' && !e.month ? 'Choose the month, or set the dates to TBA.' : null
    const urlError = (value: string) => (value.trim() && !safeHttpUrl(value.trim()) ? 'Enter a full web address starting with https://' : null)
    const invalid = !!(dateError || startMissing || urlError(e.edition_url) || urlError(s.website_url))

    const submit = async (event: React.FormEvent) => {
        event.preventDefault()
        if (invalid) return
        const start = e.date_precision === 'exact' ? e.start_date : e.date_precision === 'month' ? `${e.month}-01` : null
        const nextEdition: EditionPatch = {
            date_precision: e.date_precision as DatePrecision,
            start_date: start || null,
            end_date: e.date_precision === 'exact' ? (e.end_date || e.start_date || null) : null,
            city: blank(e.city),
            country: blank(e.country),
            venue: blank(e.venue),
            venue_address: blank(e.venue_address),
            attendance_mode: e.attendance_mode,
            status: e.status,
            accepts_exhibitors: fromTri(e.accepts_exhibitors),
            accepts_sponsors: fromTri(e.accepts_sponsors),
            edition_url: blank(e.edition_url),
            expo_hours: blank(e.expo_hours),
        }
        const editionChanges = diff(edition as unknown as Record<string, unknown>, nextEdition as Record<string, unknown>) as EditionPatch
        const nextSeries: SeriesPatch = {
            organizer: blank(s.organizer),
            website_url: blank(s.website_url),
            frequency: s.frequency,
            format: s.format,
            categories: s.categories,
            description: blank(s.description),
        }
        const seriesChanges = diff(series as unknown as Record<string, unknown>, nextSeries as Record<string, unknown>) as SeriesPatch
        try {
            if (Object.keys(seriesChanges).length) await updateSeries.mutateAsync({ id: series.id, patch: seriesChanges })
            if (Object.keys(editionChanges).length) await updateEdition.mutateAsync({ id: edition.id, updatedAt: edition.updated_at, patch: editionChanges })
            onOpenChange(false)
        } catch {
            // The mutation hook already shows the error; keep the dialog open so nothing typed is lost.
        }
    }
    const pending = updateEdition.isPending || updateSeries.isPending

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
                <form onSubmit={submit} className="space-y-6">
                    <DialogHeader>
                        <DialogTitle>Edit event details</DialogTitle>
                        <DialogDescription>Facts about the event itself. Your edits are recorded as manual entries in the evidence list.</DialogDescription>
                    </DialogHeader>

                    <fieldset className="space-y-4">
                        <legend className="mb-2 text-sm font-semibold">{edition.name}</legend>
                        <div className="grid gap-4 sm:grid-cols-3">
                            <Field label="How precise are the dates?">
                                <Select value={e.date_precision} onValueChange={(v) => setEdition({ date_precision: v as DatePrecision })}>
                                    <SelectTrigger><SelectValue /></SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="exact">Exact dates</SelectItem>
                                        <SelectItem value="month">Month only</SelectItem>
                                        <SelectItem value="tba">Not announced</SelectItem>
                                    </SelectContent>
                                </Select>
                            </Field>
                            {e.date_precision === 'exact' && (
                                <>
                                    <Field label="Start date" error={startMissing}><Input type="date" value={e.start_date} onChange={(v) => setEdition({ start_date: v.target.value })} /></Field>
                                    <Field label="End date" error={dateError}><Input type="date" value={e.end_date} min={e.start_date || undefined} onChange={(v) => setEdition({ end_date: v.target.value })} /></Field>
                                </>
                            )}
                            {e.date_precision === 'month' && (
                                <Field label="Month" error={startMissing}><Input type="month" value={e.month} onChange={(v) => setEdition({ month: v.target.value })} /></Field>
                            )}
                        </div>
                        <div className="grid gap-4 sm:grid-cols-3">
                            <Field label="In person or online"><Choice value={e.attendance_mode} onChange={(v) => setEdition({ attendance_mode: v as AttendanceMode | null })} options={MODE_LABELS} /></Field>
                            <Field label="City"><Input value={e.city} onChange={(v) => setEdition({ city: v.target.value })} maxLength={120} /></Field>
                            <Field label="Country"><Input value={e.country} onChange={(v) => setEdition({ country: v.target.value })} maxLength={120} /></Field>
                        </div>
                        <div className="grid gap-4 sm:grid-cols-2">
                            <Field label="Venue"><Input value={e.venue} onChange={(v) => setEdition({ venue: v.target.value })} maxLength={300} /></Field>
                            <Field label="Venue address"><Input value={e.venue_address} onChange={(v) => setEdition({ venue_address: v.target.value })} maxLength={500} /></Field>
                        </div>
                        <div className="grid gap-4 sm:grid-cols-3">
                            <Field label="Status"><Choice value={e.status} onChange={(v) => setEdition({ status: v as EditionStatus | null })} options={STATUS_LABELS} /></Field>
                            <Field label="Takes exhibitors?">
                                <Select value={e.accepts_exhibitors} onValueChange={(v) => setEdition({ accepts_exhibitors: v })}>
                                    <SelectTrigger><SelectValue /></SelectTrigger>
                                    <SelectContent><SelectItem value={UNSET}>Unknown</SelectItem><SelectItem value="yes">Yes</SelectItem><SelectItem value="no">No</SelectItem></SelectContent>
                                </Select>
                            </Field>
                            <Field label="Takes sponsors?">
                                <Select value={e.accepts_sponsors} onValueChange={(v) => setEdition({ accepts_sponsors: v })}>
                                    <SelectTrigger><SelectValue /></SelectTrigger>
                                    <SelectContent><SelectItem value={UNSET}>Unknown</SelectItem><SelectItem value="yes">Yes</SelectItem><SelectItem value="no">No</SelectItem></SelectContent>
                                </Select>
                            </Field>
                        </div>
                        <div className="grid gap-4 sm:grid-cols-2">
                            <Field label="This edition's page" error={urlError(e.edition_url)}><Input type="url" value={e.edition_url} onChange={(v) => setEdition({ edition_url: v.target.value })} placeholder="https://" maxLength={1000} /></Field>
                            <Field label="Expo hours"><Input value={e.expo_hours} onChange={(v) => setEdition({ expo_hours: v.target.value })} maxLength={500} /></Field>
                        </div>
                    </fieldset>

                    <fieldset className="space-y-4 border-t border-border pt-4">
                        <legend className="mb-1 text-sm font-semibold">{series.name}</legend>
                        <p className="text-xs text-muted-foreground">
                            {editionCount > 1 ? `These apply to all ${editionCount} editions of this event.` : 'These apply to every edition of this event.'}
                        </p>
                        <div className="grid gap-4 sm:grid-cols-2">
                            <Field label="Organizer"><Input value={s.organizer} onChange={(v) => setSeries({ organizer: v.target.value })} maxLength={300} /></Field>
                            <Field label="Official website" error={urlError(s.website_url)}><Input type="url" value={s.website_url} onChange={(v) => setSeries({ website_url: v.target.value })} placeholder="https://" maxLength={1000} /></Field>
                            <Field label="How often it runs"><Choice value={s.frequency} onChange={(v) => setSeries({ frequency: v as Frequency | null })} options={FREQUENCY_LABELS} /></Field>
                            <Field label="Format"><Choice value={s.format} onChange={(v) => setSeries({ format: v as SeriesFormat | null })} options={FORMAT_LABELS} /></Field>
                        </div>
                        <Field label="Categories">
                            <div className="flex flex-wrap gap-2">
                                {Object.entries(CATEGORY_LABELS).map(([key, label]) => {
                                    const on = s.categories.includes(key)
                                    return (
                                        <button
                                            key={key}
                                            type="button"
                                            aria-pressed={on}
                                            onClick={() => setSeries({ categories: on ? s.categories.filter((c) => c !== key) : [...s.categories, key] })}
                                            className={`rounded-full border px-3 py-1 text-xs ${on ? 'border-indigo-500 bg-indigo-50 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200' : 'border-border text-muted-foreground hover:bg-muted'}`}
                                        >
                                            {label}
                                        </button>
                                    )
                                })}
                            </div>
                        </Field>
                        <Field label="Description"><Textarea value={s.description} onChange={(v) => setSeries({ description: v.target.value })} rows={3} maxLength={4000} /></Field>
                    </fieldset>

                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
                        <Button type="submit" disabled={pending || invalid}>{pending ? 'Saving…' : 'Save'}</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}
