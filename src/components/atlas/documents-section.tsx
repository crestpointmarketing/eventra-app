'use client'

import { useMemo, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { AlertTriangle, ClipboardPaste, Download, FileText, Loader2, RefreshCw, Sparkles, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import {
    ACCEPT,
    DOCUMENT_TYPES,
    DuplicateDocumentError,
    UNPARSED_TYPES,
    acceptExtraction,
    discardExtraction,
    documentDownloadUrl,
    parseDocument,
    uploadDocument,
    uploadPastedText,
    uploadProblem,
    type AcceptPayload,
    type DocumentType,
    type StoredExtraction,
} from '@/lib/api/atlas-documents'
import { formatDateOnly } from '@/lib/date-only'
import { REQUIRED_FIELD_LABELS, formatMoney } from '@/lib/atlas/types'
import type { AtlasDetail } from '@/lib/api/atlas'

const FIELD_LABELS: Record<string, string> = {
    ...REQUIRED_FIELD_LABELS, city: 'City', country: 'Country', venue_address: 'Venue address', expo_hours: 'Expo hours',
    expected_attendees: 'Expected attendees', exhibitor_count: 'Exhibitors', speaker_count: 'Speakers', track_count: 'Tracks',
    job_levels: 'Job levels', industries: 'Industries', company_sizes: 'Company sizes', regions: 'Regions',
    service_contractors: 'Service contractors', shipping_notes: 'Shipping', warehouse_address: 'Advance warehouse', venue_shipping_address: 'Direct-to-venue address',
    booth_inclusions: 'Booth includes', lead_capture_method: 'Lead capture', hotel_notes: 'Hotel', venue_rules: 'Venue rules',
}
const STATUS_TEXT: Record<string, string> = { pending: 'Not read yet', parsing: 'Reading…', review: 'Ready to review', done: 'Reviewed', failed: 'Could not be read' }

function show(value: unknown): string {
    if (value === null || value === undefined || value === '') return '—'
    if (Array.isArray(value)) return value.join(', ')
    if (typeof value === 'object') return Object.entries(value as Record<string, unknown>).map(([k, v]) => `${k}: ${v}${typeof v === 'number' ? '%' : ''}`).join(' · ')
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return formatDateOnly(value)
    if (typeof value === 'number') return value.toLocaleString('en-US')
    return String(value)
}
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
const norm = (s: unknown) => String(s ?? '').trim().toLowerCase()
const fileSize = (bytes: number | null) => (bytes === null ? '' : bytes > 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

function Quote({ quote, page }: { quote: string; page: number | null }) {
    return <q className="block text-xs italic text-muted-foreground">{quote}{page ? <span className="not-italic"> (p. {page})</span> : null}</q>
}

// ------------------------------------------------------------------ review --

type Row = { key: string; group: string; title: string; detail?: string; current?: string; quote: string; page: number | null; status: 'new' | 'change' | 'same' | 'duplicate' }

function buildRows(x: StoredExtraction, d: AtlasDetail): Row[] {
    const rows: Row[] = []
    const current: Record<string, Record<string, unknown>> = { edition: d.edition as unknown as Record<string, unknown>, audience: d.audience ?? {}, logistics: d.logistics ?? {} }
    for (const group of ['edition', 'audience', 'logistics'] as const) {
        for (const [field, f] of Object.entries(x[group] ?? {})) {
            const now = current[group][field]
            const empty = now === null || now === undefined || now === '' || (Array.isArray(now) && now.length === 0)
            rows.push({
                key: `${group}.${field}`, group: group === 'edition' ? 'Event facts' : group === 'audience' ? 'Audience' : 'Venue & logistics',
                title: FIELD_LABELS[field] ?? field, detail: show(f.value), current: empty ? undefined : show(now),
                quote: f.quote, page: f.page, status: empty ? 'new' : same(now, f.value) ? 'same' : 'change',
            })
        }
    }
    x.packages.forEach((p, i) => rows.push({
        key: `packages.${i}`, group: 'Packages', title: p.name,
        detail: [p.price != null && p.currency ? formatMoney(p.price, p.currency) : 'Price not stated', p.booth_size, p.benefits?.length ? `${p.benefits.length} benefits` : null, p.sold_out ? 'Sold out' : null].filter(Boolean).join(' · '),
        quote: p.quote, page: p.page, status: d.packages.some((e) => norm(e.name) === norm(p.name)) ? 'duplicate' : 'new',
    }))
    x.deadlines.forEach((dl, i) => rows.push({
        key: `deadlines.${i}`, group: 'Key dates', title: dl.label || dl.deadline_type.replace(/_/g, ' '), detail: formatDateOnly(dl.due_date),
        quote: dl.quote, page: dl.page, status: d.deadlines.some((e) => e.deadline_type === dl.deadline_type && e.due_date === dl.due_date) ? 'duplicate' : 'new',
    }))
    x.tickets.forEach((t, i) => rows.push({
        key: `tickets.${i}`, group: 'Tickets', title: t.name, detail: t.price != null && t.currency ? formatMoney(t.price, t.currency) : 'Price not stated',
        quote: t.quote, page: t.page, status: d.tickets.some((e) => norm(e.name) === norm(t.name)) ? 'duplicate' : 'new',
    }))
    ;(x.hotels ?? []).forEach((h, i) => rows.push({
        key: `hotels.${i}`, group: 'Official hotels', title: h.name,
        detail: [h.nightly_rate != null && h.currency ? `${formatMoney(h.nightly_rate, h.currency)} / night` : 'Rate not stated', h.booking_deadline && `book by ${formatDateOnly(h.booking_deadline)}`, h.distance_note].filter(Boolean).join(' · '),
        quote: h.quote, page: h.page, status: (d.hotels ?? []).some((e) => norm(e.name) === norm(h.name)) ? 'duplicate' : 'new',
    }))
    x.contacts.forEach((c, i) => rows.push({
        key: `contacts.${i}`, group: 'Organizer contacts', title: c.name, detail: [c.title, c.role, c.email, c.phone].filter(Boolean).join(' · '),
        quote: c.quote, page: c.page, status: d.contacts.some((e) => norm(e.name) === norm(c.name) || (c.email && norm(e.email) === norm(c.email))) ? 'duplicate' : 'new',
    }))
    return rows
}

function buildPayload(x: StoredExtraction, selected: Set<string>): AcceptPayload {
    const payload: AcceptPayload = { edition: {}, audience: {}, logistics: {}, facts: [], packages: [], deadlines: [], tickets: [], contacts: [], hotels: [] }
    for (const group of ['edition', 'audience', 'logistics'] as const) {
        for (const [field, f] of Object.entries(x[group] ?? {})) {
            if (!selected.has(`${group}.${field}`)) continue
            payload[group][field] = f.value
            payload.facts.push({ field_key: field, value: f.value, quote: f.quote, page: f.page })
        }
    }
    // Items keep their quote and page: the database stores them as the item's evidence.
    payload.packages = x.packages.filter((_, i) => selected.has(`packages.${i}`))
    payload.deadlines = x.deadlines.filter((_, i) => selected.has(`deadlines.${i}`))
    payload.tickets = x.tickets.filter((_, i) => selected.has(`tickets.${i}`))
    payload.contacts = x.contacts.filter((_, i) => selected.has(`contacts.${i}`))
    payload.hotels = (x.hotels ?? []).filter((_, i) => selected.has(`hotels.${i}`))
    return payload
}

function ReviewDialog({ doc, detail, onClose }: { doc: any; detail: AtlasDetail; onClose: () => void }) {
    const queryClient = useQueryClient()
    const extraction = doc.extraction as StoredExtraction
    const rows = useMemo(() => buildRows(extraction, detail), [extraction, detail])
    // A file that never names this event was probably uploaded to the wrong page: nothing
    // is pre-ticked and adding needs an explicit confirmation.
    const wrongEvent = extraction.event_check?.mentioned === false
    const lookalike = extraction.event_check?.looks_like ?? null
    const [confirmedEvent, setConfirmedEvent] = useState(false)
    const [selected, setSelected] = useState(() => new Set(wrongEvent ? [] : rows.filter((r) => r.status === 'new').map((r) => r.key)))
    const toggle = (key: string) => setSelected((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n })
    const done = () => { queryClient.invalidateQueries({ queryKey: ['atlas'] }); onClose() }
    const accept = useMutation({
        mutationFn: () => acceptExtraction(doc.id, buildPayload(extraction, selected)),
        onSuccess: () => { toast.success(`${selected.size} detail${selected.size === 1 ? '' : 's'} added to the atlas`); done() },
        onError: (e) => toast.error(e instanceof Error ? e.message : 'Nothing was saved.'),
    })
    const discard = useMutation({
        mutationFn: () => discardExtraction(doc.id),
        onSuccess: () => { toast.success('Proposals discarded'); done() },
        onError: (e) => toast.error(e instanceof Error ? e.message : 'Try again.'),
    })
    const groups = [...new Set(rows.map((r) => r.group))]

    return (
        <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle>Review what was found</DialogTitle>
                    <DialogDescription>
                        {doc.title}. Each value below was found word for word in the document; tick what should go into the atlas.
                    </DialogDescription>
                </DialogHeader>
                {wrongEvent && (
                    <div role="alert" className="space-y-2 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200">
                        <p className="flex gap-2 font-medium">
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                            <span>
                                This file never mentions {detail.edition.name}
                                {lookalike ? <>. It looks like it is about <strong>{lookalike}</strong>.</> : '.'}
                            </span>
                        </p>
                        <p>If it was uploaded to the wrong event, choose Discard all and upload it on the right event&apos;s page. Nothing has been ticked for you.</p>
                        <label className="flex cursor-pointer items-center gap-2">
                            <input type="checkbox" className="size-4 accent-red-600" checked={confirmedEvent} onChange={(e) => setConfirmedEvent(e.target.checked)} />
                            This file is about {detail.edition.name}
                        </label>
                    </div>
                )}
                {extraction.summary && <p className="rounded-lg bg-muted/50 p-3 text-sm">{extraction.summary}</p>}
                {(extraction.dropped > 0 || extraction.truncated) && (
                    <p className="flex gap-2 text-xs text-muted-foreground">
                        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                        {[extraction.dropped > 0 && `${extraction.dropped} proposed value${extraction.dropped === 1 ? ' was' : 's were'} discarded because ${extraction.dropped === 1 ? 'it' : 'they'} could not be found in the document.`,
                            extraction.truncated && 'The document is very long; only the first part was read.'].filter(Boolean).join(' ')}
                    </p>
                )}
                <div className="space-y-5">
                    {groups.map((group) => (
                        <fieldset key={group} className="space-y-2">
                            <legend className="text-sm font-semibold">{group}</legend>
                            {rows.filter((r) => r.group === group).map((r) => (
                                <label key={r.key} className={`flex gap-3 rounded-lg border p-3 ${r.status === 'same' ? 'border-border opacity-60' : 'cursor-pointer border-border hover:bg-muted/30'}`}>
                                    <input type="checkbox" className="mt-1 size-4 shrink-0 accent-indigo-600" checked={selected.has(r.key)} disabled={r.status === 'same'} onChange={() => toggle(r.key)} />
                                    <span className="min-w-0 flex-1 space-y-1">
                                        <span className="flex flex-wrap items-baseline justify-between gap-2">
                                            <span className="text-sm font-medium">{r.title}</span>
                                            {r.status === 'change' && <span className="text-xs font-medium text-amber-700 dark:text-amber-300">Replaces current value: {r.current}</span>}
                                            {r.status === 'same' && <span className="text-xs text-muted-foreground">Already in the atlas</span>}
                                            {r.status === 'duplicate' && <span className="text-xs text-amber-700 dark:text-amber-300">Possibly already listed</span>}
                                        </span>
                                        {r.detail && <span className="block break-words text-sm">{r.detail}</span>}
                                        <Quote quote={r.quote} page={r.page} />
                                    </span>
                                </label>
                            ))}
                        </fieldset>
                    ))}
                </div>
                <DialogFooter className="gap-2 sm:justify-between">
                    <Button type="button" variant="ghost" onClick={() => discard.mutate()} disabled={discard.isPending || accept.isPending}>Discard all</Button>
                    <div className="flex gap-2">
                        <Button type="button" variant="outline" onClick={onClose}>Later</Button>
                        <Button type="button" onClick={() => accept.mutate()} disabled={!selected.size || (wrongEvent && !confirmedEvent) || accept.isPending || discard.isPending}>
                            {accept.isPending ? 'Saving…' : `Add ${selected.size} to atlas`}
                        </Button>
                    </div>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}

// ------------------------------------------------------------------ upload --

function UploadDialog({ editionId, mode, onClose, onUploaded }: { editionId: string; mode: 'file' | 'paste'; onClose: () => void; onUploaded: (doc: { id: string; parse_status: string }, read: boolean) => void }) {
    const [docType, setDocType] = useState<DocumentType>(mode === 'paste' ? 'organizer_email' : 'prospectus')
    const [file, setFile] = useState<File | null>(null)
    const [title, setTitle] = useState('')
    const [text, setText] = useState('')
    const [read, setRead] = useState(true)
    const [duplicate, setDuplicate] = useState<string | null>(null)
    const [dragging, setDragging] = useState(false)
    const inputRef = useRef<HTMLInputElement>(null)
    const problem = mode === 'file' && file ? uploadProblem(file) : null
    const parseable = !UNPARSED_TYPES.includes(docType) && !(file && file.type.startsWith('image/'))

    const upload = useMutation({
        mutationFn: (allowDuplicate: boolean) => mode === 'file'
            ? uploadDocument({ editionId, file: file!, docType, title, allowDuplicate })
            : uploadPastedText({ editionId, text, title: title || 'Pasted email', docType }),
        onSuccess: (doc) => { onUploaded(doc, read && parseable); onClose() },
        onError: (e) => {
            if (e instanceof DuplicateDocumentError) setDuplicate(e.message)
            else toast.error(e instanceof Error ? e.message : 'Upload failed.')
        },
    })
    const pick = (f: File | undefined) => { if (f) { setFile(f); setDuplicate(null) } }
    const ready = mode === 'file' ? !!file && !problem : text.trim().length >= 40

    return (
        <Dialog open onOpenChange={(o) => { if (!o && !upload.isPending) onClose() }}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>{mode === 'file' ? 'Upload an organizer document' : 'Paste an email or notes'}</DialogTitle>
                    <DialogDescription>Stored privately for the team. Contracts and invoices are kept as files and never read into the atlas.</DialogDescription>
                </DialogHeader>
                <div className="space-y-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1.5">
                            <Label className="text-xs text-muted-foreground">What is it?</Label>
                            <Select value={docType} onValueChange={(v) => setDocType(v as DocumentType)}>
                                <SelectTrigger><SelectValue /></SelectTrigger>
                                <SelectContent>{Object.entries(DOCUMENT_TYPES).map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-1.5">
                            <Label className="text-xs text-muted-foreground">Title (optional)</Label>
                            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={mode === 'file' ? file?.name ?? '' : 'e.g. Email from Amy, Oct 19'} maxLength={200} />
                        </div>
                    </div>
                    {mode === 'file' ? (
                        <div
                            onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
                            onDragLeave={() => setDragging(false)}
                            onDrop={(e) => { e.preventDefault(); setDragging(false); pick(e.dataTransfer.files[0]) }}
                            className={`flex flex-col items-center gap-2 rounded-xl border-2 border-dashed p-6 text-center text-sm ${dragging ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950' : 'border-border'}`}
                        >
                            <Upload className="h-6 w-6 text-muted-foreground" />
                            {file ? <p className="break-all font-medium">{file.name} <span className="font-normal text-muted-foreground">({fileSize(file.size)})</span></p> : <p className="text-muted-foreground">Drag a file here, or</p>}
                            <Button type="button" variant="outline" size="sm" onClick={() => inputRef.current?.click()}>{file ? 'Choose another file' : 'Choose a file'}</Button>
                            <input ref={inputRef} type="file" accept={ACCEPT} className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
                            <p className="text-xs text-muted-foreground">PDF, Word, Excel, text, .eml or images · up to 25 MB</p>
                            {problem && <p className="text-xs text-red-600">{problem}</p>}
                        </div>
                    ) : (
                        <div className="space-y-1.5">
                            <Label className="text-xs text-muted-foreground">Text</Label>
                            <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={10} placeholder="Paste the organizer's email, including dates, prices and contact details." maxLength={200_000} />
                        </div>
                    )}
                    {parseable ? (
                        <label className="flex items-center gap-2 text-sm">
                            <input type="checkbox" className="size-4 accent-indigo-600" checked={read} onChange={(e) => setRead(e.target.checked)} />
                            Read it now and propose details to add (uses one AI request)
                        </label>
                    ) : (
                        <p className="text-xs text-muted-foreground">{file?.type.startsWith('image/') ? 'Images are stored but not read automatically yet.' : 'This type is stored as a file only.'}</p>
                    )}
                    {duplicate && (
                        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">
                            {duplicate} <button type="button" className="font-medium underline" onClick={() => upload.mutate(true)}>Upload it again anyway</button>
                        </div>
                    )}
                </div>
                <DialogFooter>
                    <Button type="button" variant="outline" onClick={onClose} disabled={upload.isPending}>Cancel</Button>
                    <Button type="button" onClick={() => upload.mutate(false)} disabled={!ready || upload.isPending}>{upload.isPending ? 'Uploading…' : 'Upload'}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}

// ----------------------------------------------------------------- section --

export function DocumentsSection({ detail }: { detail: AtlasDetail }) {
    const queryClient = useQueryClient()
    const [uploading, setUploading] = useState<'file' | 'paste' | null>(null)
    const [reviewing, setReviewing] = useState<string | null>(null)
    const [reading, setReading] = useState<Set<string>>(new Set())
    const refresh = () => queryClient.invalidateQueries({ queryKey: ['atlas'] })

    const read = async (id: string) => {
        setReading((s) => new Set(s).add(id))
        try {
            const result = await parseDocument(id)
            if (result.empty) toast.info('The document was read, but nothing new could be confirmed from it.')
            else { toast.success('Document read. Review the proposed details.'); setReviewing(id) }
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'The document could not be read.')
        } finally {
            setReading((s) => { const n = new Set(s); n.delete(id); return n })
            refresh()
        }
    }
    const open = async (path: string | null | undefined) => {
        if (!path) return
        // Open the tab first so the browser does not block it as a pop-up.
        const tab = window.open('', '_blank')
        try {
            const url = await documentDownloadUrl(path)
            if (tab) { tab.opener = null; tab.location.href = url } else window.location.assign(url)
        } catch (e) {
            tab?.close()
            toast.error(e instanceof Error ? e.message : 'The file could not be opened.')
        }
    }
    const reviewDoc = detail.documents.find((d) => d.id === reviewing && d.parse_status === 'review' && d.extraction)

    return (
        <section aria-labelledby="documents" className="space-y-3 rounded-2xl border border-border bg-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="documents" className="text-base font-semibold">Documents{detail.documents.length > 0 && <span className="ml-2 text-sm font-normal text-muted-foreground">{detail.documents.length}</span>}</h2>
                <div className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => setUploading('paste')}><ClipboardPaste className="mr-1.5 h-3.5 w-3.5" />Paste email</Button>
                    <Button size="sm" onClick={() => setUploading('file')}><Upload className="mr-1.5 h-3.5 w-3.5" />Upload</Button>
                </div>
            </div>
            {detail.documents.length === 0 ? (
                <p className="text-sm text-muted-foreground">Upload the prospectus, exhibitor manual, order forms or organizer emails. Prices, deadlines, contacts and logistics are read out for you to confirm.</p>
            ) : (
                <ul className="divide-y divide-border">
                    {detail.documents.map((d) => {
                        const busy = reading.has(d.id) || d.parse_status === 'parsing'
                        const x = d.extraction as StoredExtraction | null
                        const proposals = x ? Object.keys(x.edition ?? {}).length + Object.keys(x.audience ?? {}).length + Object.keys(x.logistics ?? {}).length + x.packages.length + x.deadlines.length + x.tickets.length + x.contacts.length + (x.hotels ?? []).length : 0
                        return (
                            <li key={d.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                                <div className="flex min-w-0 gap-2">
                                    <FileText className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                                    <div className="min-w-0">
                                        <button type="button" onClick={() => open(d.source?.storage_path)} className="break-all text-left text-sm font-medium hover:underline">{d.title || d.source?.title || 'Document'}</button>
                                        <p className="text-xs text-muted-foreground">
                                            {[DOCUMENT_TYPES[d.doc_type as DocumentType] ?? d.doc_type, fileSize(d.file_size), new Date(d.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })].filter(Boolean).join(' · ')}
                                        </p>
                                        <p className={`text-xs ${d.parse_status === 'failed' ? 'text-red-600' : d.parse_status === 'review' ? 'text-indigo-700 dark:text-indigo-300' : 'text-muted-foreground'}`}>
                                            {busy ? 'Reading… this can take up to a minute' : d.parse_status === 'review' ? `${proposals} detail${proposals === 1 ? '' : 's'} ready to review` : STATUS_TEXT[d.parse_status]}
                                            {d.parse_error && !busy && ` — ${d.parse_error}`}
                                        </p>
                                    </div>
                                </div>
                                <div className="flex shrink-0 gap-1">
                                    {d.source?.storage_path && <Button size="sm" variant="ghost" onClick={() => open(d.source.storage_path)} aria-label="Open file"><Download className="h-3.5 w-3.5" /></Button>}
                                    {busy && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Reading" />}
                                    {!busy && d.parse_status === 'review' && <Button size="sm" onClick={() => setReviewing(d.id)}>Review</Button>}
                                    {!busy && (d.parse_status === 'pending' || d.parse_status === 'failed') && !UNPARSED_TYPES.includes(d.doc_type as DocumentType) && !(d.mime_type ?? '').startsWith('image/') && (
                                        <Button size="sm" variant="outline" onClick={() => read(d.id)}>
                                            {d.parse_status === 'failed' ? <><RefreshCw className="mr-1.5 h-3.5 w-3.5" />Try again</> : <><Sparkles className="mr-1.5 h-3.5 w-3.5" />Read</>}
                                        </Button>
                                    )}
                                </div>
                            </li>
                        )
                    })}
                </ul>
            )}
            {uploading && (
                <UploadDialog editionId={detail.edition.id} mode={uploading} onClose={() => setUploading(null)}
                    onUploaded={(doc, shouldRead) => { refresh(); toast.success('Uploaded'); if (shouldRead && doc.parse_status === 'pending') read(doc.id) }} />
            )}
            {reviewDoc && <ReviewDialog doc={reviewDoc} detail={detail} onClose={() => setReviewing(null)} />}
        </section>
    )
}
