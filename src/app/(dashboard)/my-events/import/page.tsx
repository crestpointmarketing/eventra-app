'use client'

import { useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { AlertTriangle, ArrowLeft, CheckCircle2, FileSpreadsheet, FileText, Loader2, Sparkles, Undo2, Upload } from 'lucide-react'
import { useHistoryList } from '@/hooks/useMyEvents'
import { useIsAdmin } from '@/hooks/useIsAdmin'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select'
import { applyHistoryImport, fetchImports, fetchLibraryNames, readDocument, suggestColumns, undoHistoryImport, type ImportResult, type PastImport } from '@/lib/api/history-import'
import { PARTICIPATION_LABELS, formatMoney, type ParticipationType } from '@/lib/atlas/types'
import { localDateKey } from '@/lib/date-only'
import { refreshEventData } from '@/lib/query-refresh'
import { UnreadableFileError, readSpreadsheet } from '@/lib/my-events/import-file'
import {
    FIELDS, FIELD_KEYS, defaultTarget, guessColumns, matchEvent, planEvent, readEvents, sheetShape,
    type ColumnMap, type FieldKey, type ImportEvent, type ImportItem, type LibrarySeries, type RawSheet, type SheetShape, type Target,
} from '@/lib/my-events/import'
import type { HistoryParticipation } from '@/lib/my-events/history'

const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'CHF', 'JPY', 'CNY', 'SGD', 'AED', 'INR']
const TYPES: ParticipationType[] = ['sponsor', 'exhibitor', 'attendee', 'speaker', 'watching', 'declined']

interface Loaded {
    fileName: string; sheets: RawSheet[]; shapes: SheetShape[]; columns: ColumnMap[]; included: boolean[]; byAI: boolean
    /** Set when the file is a document rather than a spreadsheet: what was read from it. */
    document?: { events: ImportEvent[]; dropped: number; summary: string | null; truncated: boolean }
}
const MAX_DOCUMENT_BYTES = 4 * 1024 * 1024
const isSpreadsheet = (file: File) => /\.(xlsx|csv)$/i.test(file.name) || file.type === 'text/csv'

const targetValue = (t: Target | null) => (!t ? '' : t.kind === 'edition' ? `e:${t.seriesId}:${t.editionId}` : t.kind === 'new_edition' ? `n:${t.seriesId}` : t.kind)
function parseTarget(value: string): Target | null {
    const [kind, seriesId, editionId] = value.split(':')
    if (kind === 'e') return { kind: 'edition', seriesId, editionId }
    if (kind === 'n') return { kind: 'new_edition', seriesId }
    if (kind === 'new_series' || kind === 'skip') return { kind }
    return null
}

/** The choices one library event offers for a given year: its edition that year, or adding that year. */
function seriesOptions(series: LibrarySeries, year: number | null) {
    if (year === null) return []
    const same = series.editions.filter((e) => e.year === year)
    return same.length
        ? same.map((e) => ({ value: `e:${series.id}:${e.id}`, label: e.name }))
        : [{ value: `n:${series.id}`, label: `${series.name} — add ${year} to the library` }]
}

function costTotal(costs: ImportItem['costs']) {
    const totals = new Map<string, number>()
    for (const c of costs) totals.set(c.currency, (totals.get(c.currency) ?? 0) + Math.round(c.amount * 100))
    return [...totals.entries()].map(([currency, minor]) => formatMoney(minor / 100, currency)).join(' + ')
}

export default function ImportHistoryPage() {
    const queryClient = useQueryClient()
    const admin = useIsAdmin()
    const history = useHistoryList()
    const library = useQuery({ queryKey: ['atlas', 'library-names'], queryFn: fetchLibraryNames })
    const imports = useQuery({ queryKey: ['my-events', 'imports'], queryFn: fetchImports, enabled: admin.data === true })

    const input = useRef<HTMLInputElement>(null)
    const [reading, setReading] = useState(false)
    const [loaded, setLoaded] = useState<Loaded | null>(null)
    const [step, setStep] = useState<'columns' | 'review'>('columns')
    const [currency, setCurrency] = useState('')
    const [targets, setTargets] = useState<Record<string, Target | null>>({})
    const [types, setTypes] = useState<Record<string, ParticipationType>>({})
    const [years, setYears] = useState<Record<string, number>>({})
    const [fileType, setFileType] = useState<Record<string, boolean>>({})
    const [result, setResult] = useState<ImportResult | null>(null)
    const [confirmUndo, setConfirmUndo] = useState<string | null>(null)
    const today = localDateKey()

    async function choose(file: File | undefined) {
        if (!file) return
        setReading(true)
        setResult(null)
        try {
            if (!isSpreadsheet(file)) {
                if (file.size > MAX_DOCUMENT_BYTES) throw new UnreadableFileError('This document is larger than 4 MB. Split it, or export only the pages you need.')
                const reading = await readDocument(file)
                setLoaded({ fileName: file.name, sheets: [], shapes: [], columns: [], included: [], byAI: true, document: reading })
                setStep('review'); setTargets({}); setTypes({}); setYears({}); setFileType({}); setCurrency('')
                return
            }
            const sheets = await readSpreadsheet(file)
            const shapes = sheets.map((s) => sheetShape(s))
            const suggested = await suggestColumns(shapes)
            const columns = shapes.map((shape, i) => suggested?.[i] && Object.values(suggested[i]).includes('event_name') ? suggested[i] : guessColumns(shape.headers, shape.samples))
            setLoaded({ fileName: file.name, sheets, shapes, columns, included: columns.map((c) => Object.values(c).includes('event_name')), byAI: !!suggested })
            setStep('columns'); setTargets({}); setTypes({}); setYears({}); setFileType({}); setCurrency('')
        } catch (error) {
            toast.error(error instanceof Error && error.message ? error.message : 'This file could not be read. Check that it opens on your computer, then try again.')
        } finally {
            setReading(false)
            if (input.current) input.current.value = ''
        }
    }

    const events = useMemo(() => {
        if (!loaded) return []
        const read = loaded.document ? loaded.document.events : readEvents(loaded.sheets.map((sheet, i) => ({ sheet, columns: loaded.columns[i] })).filter((_, i) => loaded.included[i]))
        return read.map((e): ImportEvent => (e.year === null && years[e.key] ? { ...e, year: years[e.key], issues: e.issues.filter((i) => !i.startsWith('No year')) } : e))
    }, [loaded, years])

    const participations = useMemo(() => {
        const map = new Map<string, HistoryParticipation>()
        for (const series of history.data ?? []) for (const edition of series.editions) if (edition.participation) map.set(edition.id, edition.participation)
        return map
    }, [history.data])
    const seriesById = useMemo(() => new Map((library.data ?? []).map((s) => [s.id, s])), [library.data])

    const rows = useMemo(() => events.map((event) => {
        const match = matchEvent(event, library.data ?? [])
        const target = event.key in targets ? targets[event.key] : defaultTarget(event, match)
        const series = target && 'seriesId' in target ? seriesById.get(target.seriesId) ?? null : null
        const existing = target?.kind === 'edition' ? participations.get(target.editionId) ?? null : null
        const plan = planEvent(event, target, types[event.key] ?? null, series, existing, { currency: currency || null, fileName: loaded?.fileName ?? 'file', today, useFileType: !!fileType[event.key] })
        return { event, match, target, existing, plan }
    }), [events, library.data, targets, types, fileType, currency, participations, seriesById, loaded, today])

    const ready = rows.filter((r) => r.plan.item && !r.plan.writesNothing)
    const undecided = rows.filter((r) => r.plan.blockers.length > 0)
    const nothingNew = rows.filter((r) => r.target?.kind !== 'skip' && !r.plan.blockers.length && r.plan.writesNothing)
    const skipped = rows.filter((r) => r.target?.kind === 'skip')
    const needsCurrency = rows.some((r) => r.plan.blockers.some((b) => b.startsWith('Choose the currency')))

    const apply = useMutation({
        mutationFn: () => applyHistoryImport(loaded!.fileName, ready.map((r) => r.plan.item!)),
        onSuccess: (data) => { setResult(data); setLoaded(null); toast.success('History imported') },
        onError: (error) => toast.error(error instanceof Error ? error.message : 'The import could not be saved. Nothing was changed.'),
        onSettled: () => { refreshEventData(queryClient); void queryClient.invalidateQueries({ queryKey: ['my-events'] }); void queryClient.invalidateQueries({ queryKey: ['atlas'] }) },
    })
    const undo = useMutation({
        mutationFn: (id: string) => undoHistoryImport(id),
        onSuccess: () => { setConfirmUndo(null); setResult(null); toast.success('Import undone') },
        onError: (error) => toast.error(error instanceof Error ? error.message : 'The import could not be undone.'),
        onSettled: () => { refreshEventData(queryClient); void queryClient.invalidateQueries({ queryKey: ['my-events'] }); void queryClient.invalidateQueries({ queryKey: ['atlas'] }) },
    })

    function setColumn(sheet: number, column: number, field: FieldKey) {
        setLoaded((current) => {
            if (!current) return current
            const columns = current.columns.map((map, i) => {
                if (i !== sheet) return map
                const next: ColumnMap = { ...map }
                // One column per meaning, except costs: choosing a meaning takes it from the column that had it.
                if (field !== 'cost' && field !== 'ignore') for (const key of Object.keys(next)) if (next[Number(key)] === field) delete next[Number(key)]
                if (field === 'ignore') delete next[column]; else next[column] = field
                return next
            })
            return { ...current, columns }
        })
    }

    const header = (
        <header className="space-y-2">
            <Link href="/my-events" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" aria-hidden="true" />My Events</Link>
            <h1 className="flex items-center gap-2 text-2xl font-semibold"><FileSpreadsheet className="h-6 w-6 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />Import event history</h1>
            <p className="max-w-3xl text-sm text-muted-foreground">
                Upload the spreadsheet where your company has tracked its events, or a document about one: which ones you went to, what they cost, who went and what came of it.
                Eventra reads it, shows you what it understood, and adds it to My Events only after you confirm. Nothing already recorded is overwritten.
            </p>
        </header>
    )

    if (admin.isLoading) return <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-8">{header}<p className="text-sm text-muted-foreground">Loading…</p></div>
    if (!admin.data) {
        return (
            <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-8">
                {header}
                <p className="rounded-2xl border border-border bg-card p-4 text-sm">Only an administrator can import history in bulk. You can still add people, stays and reviews one event at a time from <Link href="/my-events" className="underline">My Events</Link>.</p>
            </div>
        )
    }

    return (
        <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-8">
            {header}

            {result && (
                <section className="space-y-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-50" aria-live="polite">
                    <p className="flex items-center gap-2 font-medium"><CheckCircle2 className="h-4 w-4" aria-hidden="true" />Imported {result.events} {result.events === 1 ? 'event' : 'events'}</p>
                    <p>
                        Added {result.costs} {result.costs === 1 ? 'cost' : 'costs'}, {result.people} {result.people === 1 ? 'person' : 'people'}, {result.stays} {result.stays === 1 ? 'stay' : 'stays'} and {result.reviews} {result.reviews === 1 ? 'review' : 'reviews'}.
                        {result.created_editions.length > 0 && <> {result.created_editions.length} new {result.created_editions.length === 1 ? 'entry was' : 'entries were'} added to the library.</>}
                        {result.skipped > 0 && <> {result.skipped} {result.skipped === 1 ? 'value was' : 'values were'} already recorded and left as they were.</>}
                    </p>
                    <Link href="/my-events" className="inline-block font-medium underline">Open My Events</Link>
                </section>
            )}

            {!loaded && (
                <section className="rounded-2xl border border-dashed border-border bg-card p-8 text-center">
                    <input ref={input} type="file" accept=".xlsx,.csv,.pdf,.docx,.txt,.md,.eml" className="sr-only" id="history-file" onChange={(e) => void choose(e.target.files?.[0])} />
                    <Upload className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden="true" />
                    <p className="mt-3 text-sm font-medium">Choose a tracker spreadsheet or a document</p>
                    <div className="mx-auto mt-2 grid max-w-3xl gap-3 text-left text-sm text-muted-foreground sm:grid-cols-2">
                        <p className="rounded-xl border border-border p-3"><span className="flex items-center gap-1.5 font-medium text-foreground"><FileSpreadsheet className="h-4 w-4" aria-hidden="true" />Spreadsheet</span>Excel (.xlsx) or CSV, up to 10 MB. One row per event, or one row per expense. The file stays on your computer; only column headings and a few example values go to the AI.</p>
                        <p className="rounded-xl border border-border p-3"><span className="flex items-center gap-1.5 font-medium text-foreground"><FileText className="h-4 w-4" aria-hidden="true" />Document</span>PDF, Word (.docx), text or email (.eml), up to 4 MB: an invoice, an expense report, a post-show report. Its text is sent to Eventra and the AI to be read, and is not stored. Every value comes with the words it was read from.</p>
                    </div>
                    <Button className="mt-4" disabled={reading} onClick={() => input.current?.click()}>
                        {reading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />Reading the file…</> : 'Choose file'}
                    </Button>
                </section>
            )}

            {loaded && step === 'columns' && (
                <section className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <h2 className="text-lg font-semibold">1. Check what each column holds</h2>
                            <p className="flex items-center gap-1 text-sm text-muted-foreground">
                                {loaded.byAI ? <><Sparkles className="h-4 w-4" aria-hidden="true" />Suggested by AI from the headings and example values.</> : 'Suggested from the column headings (the AI was not available).'} Correct anything that is wrong. Only the cell contents are imported.
                            </p>
                        </div>
                        <p className="text-sm text-muted-foreground">{loaded.fileName}</p>
                    </div>
                    {loaded.shapes.map((shape, s) => {
                        const hasName = Object.values(loaded.columns[s]).includes('event_name')
                        return (
                            <div key={shape.name} className="rounded-2xl border border-border bg-card">
                                <label className="flex items-center gap-3 border-b border-border p-4">
                                    <input type="checkbox" className="h-4 w-4" checked={loaded.included[s]} onChange={(e) => setLoaded({ ...loaded, included: loaded.included.map((v, i) => (i === s ? e.target.checked : v)) })} />
                                    <span className="font-medium">{shape.name}</span>
                                    <span className="text-sm text-muted-foreground">{shape.dataRows} {shape.dataRows === 1 ? 'row' : 'rows'}</span>
                                    {loaded.included[s] && !hasName && <span className="text-sm text-red-700 dark:text-red-300">Pick the column that holds the event name, or untick this sheet.</span>}
                                </label>
                                {loaded.included[s] && (
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-sm">
                                            <thead><tr className="text-left text-muted-foreground"><th className="px-4 py-2 font-medium">Column</th><th className="px-4 py-2 font-medium">Examples</th><th className="px-4 py-2 font-medium">Holds</th></tr></thead>
                                            <tbody>
                                                {shape.headers.map((heading, c) => (shape.samples[c].length === 0 && !heading ? null : (
                                                    <tr key={c} className="border-t border-border">
                                                        <td className="px-4 py-2 font-medium">{heading || <span className="text-muted-foreground">(no heading)</span>}</td>
                                                        <td className="max-w-md px-4 py-2 text-muted-foreground"><span className="line-clamp-2">{shape.samples[c].slice(0, 3).join(' · ') || '—'}</span></td>
                                                        <td className="px-4 py-2">
                                                            <Select value={loaded.columns[s][c] ?? 'ignore'} onValueChange={(v) => setColumn(s, c, v as FieldKey)}>
                                                                <SelectTrigger className="w-[260px]" aria-label={`What column ${heading || c + 1} holds`}><SelectValue /></SelectTrigger>
                                                                <SelectContent>{FIELD_KEYS.map((k) => <SelectItem key={k} value={k}>{FIELDS[k]}</SelectItem>)}</SelectContent>
                                                            </Select>
                                                        </td>
                                                    </tr>
                                                )))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        )
                    })}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <Button variant="outline" onClick={() => setLoaded(null)}>Choose another file</Button>
                        <div className="flex items-center gap-3">
                            <span className="text-sm text-muted-foreground">{events.length} {events.length === 1 ? 'event' : 'events'} found</span>
                            <Button disabled={!events.length || library.isLoading || history.isLoading} onClick={() => setStep('review')}>Review events</Button>
                        </div>
                    </div>
                </section>
            )}

            {loaded && step === 'review' && (
                <section className="space-y-4">
                    <div>
                        <h2 className="text-lg font-semibold">{loaded.document ? 'Review what was read' : '2. Review what will be added'}</h2>
                        <p className="text-sm text-muted-foreground">
                            {ready.length} ready · {undecided.length} need a decision · {nothingNew.length} already recorded · {skipped.length} skipped. Each row is matched to an event in the library; confirm the ones Eventra was not sure about.
                        </p>
                    </div>

                    {loaded.document && (
                        <div className="space-y-1 rounded-2xl border border-border bg-card p-4 text-sm">
                            <p className="flex items-center gap-1.5 font-medium"><FileText className="h-4 w-4" aria-hidden="true" />{loaded.fileName}</p>
                            {loaded.document.summary && <p className="text-muted-foreground">{loaded.document.summary}</p>}
                            <p className="text-muted-foreground">
                                Read by AI. Each value below was kept only because the document&apos;s own words state it; open “What the document says” on an event to check them.
                                {loaded.document.dropped > 0 && <> {loaded.document.dropped} proposed {loaded.document.dropped === 1 ? 'value was' : 'values were'} left out because the words quoted for {loaded.document.dropped === 1 ? 'it' : 'them'} did not support {loaded.document.dropped === 1 ? 'it' : 'them'}.</>}
                                {' '}Events mentioned only in passing may be missed; add those by hand.
                            </p>
                            {loaded.document.truncated && <p className="text-amber-800 dark:text-amber-200">This document is long: only the first part was read. Split it to import the rest.</p>}
                            {events.length === 0 && <p className="font-medium">Nothing about your company&apos;s events could be confirmed from this document.</p>}
                        </div>
                    )}

                    {needsCurrency && (
                        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-50">
                            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                            <span>Some amounts do not say which currency they are in. Eventra does not guess from a “$” sign.</span>
                            <Select value={currency} onValueChange={setCurrency}>
                                <SelectTrigger className="w-[150px] bg-background" aria-label="Currency of the amounts in this file"><SelectValue placeholder="Choose currency" /></SelectTrigger>
                                <SelectContent>{CURRENCIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                            </Select>
                        </div>
                    )}
                    {!needsCurrency && currency && <p className="text-sm text-muted-foreground">Amounts without a stated currency are recorded in {currency}. <button type="button" className="underline" onClick={() => setCurrency('')}>Change</button></p>}

                    <ul className="space-y-3">
                        {rows.map(({ event, match, target, existing, plan }) => {
                            const suggested = [match.series, ...match.candidates].filter((s): s is LibrarySeries => !!s)
                            const others = (library.data ?? []).filter((s) => !suggested.some((x) => x.id === s.id))
                            const skip = target?.kind === 'skip'
                            return (
                                <li key={event.key} className={`space-y-3 rounded-2xl border bg-card p-4 ${plan.blockers.length ? 'border-amber-300 dark:border-amber-800' : 'border-border'} ${skip ? 'opacity-60' : ''}`}>
                                    <div className="flex flex-wrap items-start justify-between gap-3">
                                        <div className="min-w-0">
                                            <p className="font-medium">{event.name} {event.year ?? ''}</p>
                                            <p className="text-xs text-muted-foreground">
                                                {event.evidence ? event.sources[0]?.label : [...new Set(event.sources.map((s) => s.sheet))].map((sheet) => `${sheet}: row ${event.sources.filter((s) => s.sheet === sheet).map((s) => s.row).join(', ')}`).join(' · ')}
                                            </p>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2">
                                            {event.year === null && (
                                                <Input type="number" min={1990} max={2200} placeholder="Year" aria-label={`Year of ${event.name}`} className="w-24"
                                                    onBlur={(e) => { const y = Number(e.target.value); if (Number.isInteger(y) && y >= 1990 && y <= 2200) setYears({ ...years, [event.key]: y }) }} />
                                            )}
                                            <Select value={targetValue(target)} onValueChange={(v) => setTargets({ ...targets, [event.key]: parseTarget(v) })}>
                                                <SelectTrigger className="w-[340px] max-w-full" aria-label={`Library event for ${event.name}`}><SelectValue placeholder={match.confidence === 'likely' ? 'Confirm the match…' : 'Choose…'} /></SelectTrigger>
                                                <SelectContent>
                                                    {suggested.length > 0 && event.year !== null && (
                                                        <SelectGroup>
                                                            <SelectLabel>{match.confidence === 'exact' ? 'Match in the library' : 'Similar names in the library'}</SelectLabel>
                                                            {suggested.flatMap((s) => seriesOptions(s, event.year)).map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                                                        </SelectGroup>
                                                    )}
                                                    <SelectGroup>
                                                        <SelectLabel>Other</SelectLabel>
                                                        {event.year !== null && <SelectItem value="new_series">Add “{event.name}” as a new event in the library</SelectItem>}
                                                        <SelectItem value="skip">Do not import this event</SelectItem>
                                                    </SelectGroup>
                                                    {event.year !== null && others.length > 0 && (
                                                        <SelectGroup>
                                                            <SelectLabel>All library events</SelectLabel>
                                                            {others.flatMap((s) => seriesOptions(s, event.year)).map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                                                        </SelectGroup>
                                                    )}
                                                </SelectContent>
                                            </Select>
                                        </div>
                                    </div>

                                    {!skip && (
                                        <>
                                            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                                                {!existing && !event.participation_type && target && (
                                                    <span className="flex items-center gap-2">
                                                        How the company took part
                                                        <Select value={types[event.key] ?? ''} onValueChange={(v) => setTypes({ ...types, [event.key]: v as ParticipationType })}>
                                                            <SelectTrigger className="w-[170px]" aria-label={`How the company took part in ${event.name}`}><SelectValue placeholder="Choose…" /></SelectTrigger>
                                                            <SelectContent>{TYPES.map((t) => <SelectItem key={t} value={t}>{PARTICIPATION_LABELS[t]}</SelectItem>)}</SelectContent>
                                                        </Select>
                                                    </span>
                                                )}
                                                {!existing && event.participation_type && <span>{PARTICIPATION_LABELS[event.participation_type]}</span>}
                                                {existing && !plan.typeConflict && <span>{PARTICIPATION_LABELS[existing.participation_type]} (already recorded)</span>}
                                                {plan.newCosts > 0 && plan.item && <span>{plan.newCosts} {plan.newCosts === 1 ? 'cost' : 'costs'} · {costTotal(plan.item.costs)}</span>}
                                                {plan.newCosts > 0 && !plan.item && <span>{plan.newCosts} {plan.newCosts === 1 ? 'cost' : 'costs'}</span>}
                                                {plan.newPeople > 0 && <span>{plan.newPeople} {plan.newPeople === 1 ? 'person' : 'people'}: {event.people.join(', ')}</span>}
                                                {plan.stays > 0 && <span>{plan.stays} {plan.stays === 1 ? 'stay' : 'stays'}{plan.stays === 1 && event.stay?.hotel_name ? ` at ${event.stay.hotel_name}` : ''}</span>}
                                                {plan.reviewFields > 0 && <span>{plan.reviewFields} review {plan.reviewFields === 1 ? 'field' : 'fields'}</span>}
                                                {plan.duplicateCosts + plan.knownPeople > 0 && <span className="text-muted-foreground">{plan.duplicateCosts + plan.knownPeople} already recorded, left as they are</span>}
                                                {plan.writesNothing && !plan.blockers.length && <span className="text-muted-foreground">Nothing new to add</span>}
                                            </div>
                                            {plan.typeConflict && (
                                                <label className="flex flex-wrap items-center gap-2 text-sm">
                                                    <input type="checkbox" className="h-4 w-4" checked={!!fileType[event.key]} onChange={(e) => setFileType({ ...fileType, [event.key]: e.target.checked })} />
                                                    Eventra has this as <strong>{PARTICIPATION_LABELS[plan.typeConflict.current]}</strong>; the file says <strong>{PARTICIPATION_LABELS[plan.typeConflict.file]}</strong>. Tick to use the file&apos;s.
                                                </label>
                                            )}
                                            {plan.replacesDemo && <p className="text-sm text-muted-foreground">The placeholder (demo) entries on this event will be replaced by these real ones.</p>}
                                            {plan.blockers.length > 0 && <ul className="space-y-1 text-sm text-amber-800 dark:text-amber-200">{plan.blockers.map((b) => <li key={b} className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{b}</li>)}</ul>}
                                            {event.evidence && event.evidence.length > 0 && (
                                                <details className="rounded-xl border border-border px-3 py-2 text-sm">
                                                    <summary className="cursor-pointer font-medium">What the document says ({event.evidence.length})</summary>
                                                    <ul className="mt-2 space-y-2">
                                                        {event.evidence.map((e, i) => (
                                                            <li key={i}>
                                                                <span className="font-medium">{e.label}</span>
                                                                <span className="block text-muted-foreground">“{e.quote}”{e.page ? ` — page ${e.page}` : ''}</span>
                                                            </li>
                                                        ))}
                                                    </ul>
                                                </details>
                                            )}
                                            {event.issues.length > 0 && <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">{event.issues.map((i) => <li key={i}>{i}</li>)}</ul>}
                                        </>
                                    )}
                                </li>
                            )
                        })}
                    </ul>

                    <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm">
                        {loaded.document ? <Button variant="outline" onClick={() => setLoaded(null)}>Choose another file</Button> : <Button variant="outline" onClick={() => setStep('columns')}>Back to columns</Button>}
                        <div className="flex flex-wrap items-center gap-3">
                            {undecided.length > 0 && <span className="text-sm text-muted-foreground">{undecided.length} undecided {undecided.length === 1 ? 'event' : 'events'} will not be imported.</span>}
                            <Button disabled={!ready.length || apply.isPending} onClick={() => apply.mutate()}>
                                {apply.isPending ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />Importing…</> : `Import ${ready.length} ${ready.length === 1 ? 'event' : 'events'}`}
                            </Button>
                        </div>
                    </div>
                </section>
            )}

            {!loaded && (imports.data?.length ?? 0) > 0 && (
                <section className="space-y-2">
                    <h2 className="text-lg font-semibold">Past imports</h2>
                    <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
                        {imports.data!.map((item: PastImport) => (
                            <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
                                <div>
                                    <p className="font-medium">{item.file_name}</p>
                                    <p className="text-muted-foreground">
                                        {item.created_at.slice(0, 10)} · {item.summary.events ?? 0} events, {item.summary.costs ?? 0} costs, {item.summary.people ?? 0} people, {item.summary.reviews ?? 0} reviews
                                        {item.undone_at && <> · undone {item.undone_at.slice(0, 10)}</>}
                                    </p>
                                </div>
                                {!item.undone_at && (confirmUndo === item.id ? (
                                    <span className="flex flex-wrap items-center gap-2">
                                        <span className="text-muted-foreground">Remove everything this import added?</span>
                                        <Button size="sm" variant="destructive" disabled={undo.isPending} onClick={() => undo.mutate(item.id)}>Yes, undo</Button>
                                        <Button size="sm" variant="outline" onClick={() => setConfirmUndo(null)}>Keep</Button>
                                    </span>
                                ) : (
                                    <Button size="sm" variant="outline" onClick={() => setConfirmUndo(item.id)}><Undo2 className="mr-2 h-4 w-4" aria-hidden="true" />Undo</Button>
                                ))}
                            </li>
                        ))}
                    </ul>
                </section>
            )}
        </div>
    )
}
