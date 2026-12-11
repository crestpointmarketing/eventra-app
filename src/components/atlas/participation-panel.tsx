'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ExternalLink, Pencil, Plus, Trash2 } from 'lucide-react'
import { useDeleteCost, useSaveCost, useSaveParticipation } from '@/hooks/useAtlas'
import { useIsAdmin } from '@/hooks/useIsAdmin'
import { ParticipationBadge } from '@/components/atlas/atlas-badges'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import {
    PARTICIPATION_LABELS,
    PAYMENT_LABELS,
    STAGE_LABELS,
    costTotals,
    formatMoney,
    type Participation,
    type ParticipationCost,
    type ParticipationStage,
    type ParticipationType,
    type PaymentStatus,
} from '@/lib/atlas/types'
import type { CostInput, ParticipationInput } from '@/lib/api/atlas'

const blank = (value: string) => (value.trim() ? value.trim() : null)

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
    return (
        <div className="space-y-1.5">
            <Label className="text-xs font-medium text-muted-foreground">{label}</Label>
            {children}
            {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        </div>
    )
}

function Detail({ label, value }: { label: string; value: React.ReactNode }) {
    if (value === null || value === undefined || value === '') return null
    return (
        <div>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="whitespace-pre-line text-sm">{value}</dd>
        </div>
    )
}

function ParticipationDialog({ open, onOpenChange, editionId, participation }: { open: boolean; onOpenChange: (open: boolean) => void; editionId: string; participation: Participation | null }) {
    const save = useSaveParticipation()
    const [form, setForm] = useState(() => ({
        participation_type: participation?.participation_type ?? 'watching' as ParticipationType,
        stage: participation?.stage ?? 'initial' as ParticipationStage,
        owner_names: participation?.owner_names ?? '',
        package_name: participation?.package_name ?? '',
        booth_number: participation?.booth_number ?? '',
        outcome: participation?.outcome ?? '',
        lead_capture_method: participation?.lead_capture_method ?? '',
        decision_notes: participation?.decision_notes ?? '',
        relevance_score: participation?.relevance_score?.toString() ?? '',
    }))
    const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }))
    const score = form.relevance_score.trim() === '' ? null : Number(form.relevance_score)
    const scoreInvalid = score !== null && (!Number.isInteger(score) || score < 0 || score > 100)

    const submit = (e: React.FormEvent) => {
        e.preventDefault()
        if (scoreInvalid) return
        const input: ParticipationInput = {
            participation_type: form.participation_type,
            stage: form.stage,
            owner_names: blank(form.owner_names),
            package_name: blank(form.package_name),
            booth_number: blank(form.booth_number),
            outcome: blank(form.outcome),
            lead_capture_method: blank(form.lead_capture_method),
            decision_notes: blank(form.decision_notes),
            relevance_score: score,
        }
        save.mutate({ editionId, existing: participation, input }, { onSuccess: () => onOpenChange(false) })
    }

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
                <form onSubmit={submit} className="space-y-4">
                    <DialogHeader>
                        <DialogTitle>{participation ? 'Edit participation' : 'Track this event'}</DialogTitle>
                        <DialogDescription>Your company&apos;s own decision and history for this edition. This never changes the public event facts.</DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-4 sm:grid-cols-2">
                        <Field label="How we take part">
                            <Select value={form.participation_type} onValueChange={(v) => set({ participation_type: v as ParticipationType })}>
                                <SelectTrigger><SelectValue /></SelectTrigger>
                                <SelectContent>{Object.entries(PARTICIPATION_LABELS).map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
                            </Select>
                        </Field>
                        <Field label="Stage">
                            <Select value={form.stage} onValueChange={(v) => set({ stage: v as ParticipationStage })}>
                                <SelectTrigger><SelectValue /></SelectTrigger>
                                <SelectContent>{Object.entries(STAGE_LABELS).map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
                            </Select>
                        </Field>
                        <Field label="Owners"><Input value={form.owner_names} onChange={(e) => set({ owner_names: e.target.value })} placeholder="e.g. Vivian Xie; Mark McNeill" maxLength={300} /></Field>
                        <Field label="Relevance (0–100)">
                            <Input inputMode="numeric" value={form.relevance_score} onChange={(e) => set({ relevance_score: e.target.value })} aria-invalid={scoreInvalid} maxLength={3} />
                            {scoreInvalid && <p className="text-xs text-red-600">Enter a whole number from 0 to 100, or leave it empty.</p>}
                        </Field>
                        <Field label="Package or tier"><Input value={form.package_name} onChange={(e) => set({ package_name: e.target.value })} maxLength={300} /></Field>
                        <Field label="Booth number"><Input value={form.booth_number} onChange={(e) => set({ booth_number: e.target.value })} maxLength={40} /></Field>
                    </div>
                    <Field label="Lead capture method"><Input value={form.lead_capture_method} onChange={(e) => set({ lead_capture_method: e.target.value })} maxLength={300} /></Field>
                    <Field label="Outcome / retrospective"><Textarea value={form.outcome} onChange={(e) => set({ outcome: e.target.value })} rows={3} maxLength={4000} /></Field>
                    <Field label="Decision notes"><Textarea value={form.decision_notes} onChange={(e) => set({ decision_notes: e.target.value })} rows={3} maxLength={4000} /></Field>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
                        <Button type="submit" disabled={save.isPending || scoreInvalid}>{save.isPending ? 'Saving…' : 'Save'}</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}

const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'SGD', 'CNY', 'JPY', 'AUD']

function CostDialog({ open, onOpenChange, participationId, cost }: { open: boolean; onOpenChange: (open: boolean) => void; participationId: string; cost: ParticipationCost | null }) {
    const save = useSaveCost()
    const [form, setForm] = useState(() => ({
        item: cost?.item ?? '',
        amount: cost ? String(cost.amount) : '',
        currency: cost?.currency ?? 'USD',
        vendor: cost?.vendor ?? '',
        contract_status: cost?.contract_status ?? '',
        payment_status: cost?.payment_status ?? 'unknown' as PaymentStatus,
        invoice_number: cost?.invoice_number ?? '',
        notes: cost?.notes ?? '',
    }))
    const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }))
    const amount = Number(form.amount.replace(/[,\s$]/g, ''))
    const amountInvalid = form.amount.trim() === '' || !Number.isFinite(amount) || amount < 0 || amount > 9_999_999_999
    const itemInvalid = !form.item.trim()

    const submit = (e: React.FormEvent) => {
        e.preventDefault()
        if (amountInvalid || itemInvalid) return
        const input: CostInput = {
            item: form.item.trim(),
            amount: Math.round(amount * 100) / 100,
            currency: form.currency,
            vendor: blank(form.vendor),
            contract_status: blank(form.contract_status),
            payment_status: form.payment_status,
            invoice_number: blank(form.invoice_number),
            notes: blank(form.notes),
        }
        save.mutate({ participationId, costId: cost?.id ?? null, input }, { onSuccess: () => onOpenChange(false) })
    }

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-lg">
                <form onSubmit={submit} className="space-y-4">
                    <DialogHeader>
                        <DialogTitle>{cost ? 'Edit cost' : 'Add cost'}</DialogTitle>
                        <DialogDescription>Sponsorship, booth, services, travel or any other spend for this event.</DialogDescription>
                    </DialogHeader>
                    <Field label="Item"><Input value={form.item} onChange={(e) => set({ item: e.target.value })} placeholder="e.g. Gold sponsorship" maxLength={300} aria-invalid={itemInvalid && form.item !== ''} /></Field>
                    <div className="grid grid-cols-[1fr_120px] gap-3">
                        <Field label="Amount">
                            <Input inputMode="decimal" value={form.amount} onChange={(e) => set({ amount: e.target.value })} placeholder="0.00" aria-invalid={amountInvalid && form.amount !== ''} />
                            {amountInvalid && form.amount !== '' && <p className="text-xs text-red-600">Enter an amount of 0 or more.</p>}
                        </Field>
                        <Field label="Currency">
                            <Select value={form.currency} onValueChange={(v) => set({ currency: v })}>
                                <SelectTrigger><SelectValue /></SelectTrigger>
                                <SelectContent>{CURRENCIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                            </Select>
                        </Field>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="Vendor"><Input value={form.vendor} onChange={(e) => set({ vendor: e.target.value })} maxLength={300} /></Field>
                        <Field label="Payment">
                            <Select value={form.payment_status} onValueChange={(v) => set({ payment_status: v as PaymentStatus })}>
                                <SelectTrigger><SelectValue /></SelectTrigger>
                                <SelectContent>{Object.entries(PAYMENT_LABELS).map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
                            </Select>
                        </Field>
                        <Field label="Contract"><Input value={form.contract_status} onChange={(e) => set({ contract_status: e.target.value })} placeholder="e.g. Signed 9/8" maxLength={300} /></Field>
                        <Field label="Invoice number"><Input value={form.invoice_number} onChange={(e) => set({ invoice_number: e.target.value })} maxLength={100} /></Field>
                    </div>
                    <Field label="Notes"><Textarea value={form.notes} onChange={(e) => set({ notes: e.target.value })} rows={2} maxLength={2000} /></Field>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
                        <Button type="submit" disabled={save.isPending || amountInvalid || itemInvalid}>{save.isPending ? 'Saving…' : 'Save cost'}</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}

export function ParticipationPanel({ editionId, seriesId, participation, eventId }: { editionId: string; seriesId: string; participation: Participation | null; eventId: string | null }) {
    const [editing, setEditing] = useState(false)
    const [costDialog, setCostDialog] = useState<{ cost: ParticipationCost | null } | null>(null)
    const { data: isAdmin } = useIsAdmin()
    const remove = useDeleteCost()
    const totals = participation ? costTotals(participation.costs) : []
    const linkedEvent = participation?.event_id ?? eventId

    return (
        <section aria-labelledby="participation-title" className="space-y-4 rounded-2xl border border-border bg-card p-5">
            <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                    <h2 id="participation-title" className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Our participation</h2>
                    <ParticipationBadge participation={participation} />
                </div>
                <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
                    {participation ? <><Pencil className="mr-1.5 h-3.5 w-3.5" />Edit</> : <><Plus className="mr-1.5 h-3.5 w-3.5" />Track</>}
                </Button>
            </div>

            {participation ? (
                <dl className="space-y-3">
                    <Detail label="Owners" value={participation.owner_names} />
                    <Detail label="Package" value={[participation.package_name, participation.booth_number && `Booth ${participation.booth_number}`].filter(Boolean).join(' · ')} />
                    <Detail label="Lead capture" value={participation.lead_capture_method} />
                    <Detail label="Outcome" value={participation.outcome} />
                    <Detail label="Decision notes" value={participation.decision_notes} />
                    <Detail label="Relevance" value={participation.relevance_score !== null ? `${participation.relevance_score} / 100` : null} />
                </dl>
            ) : (
                <p className="text-sm text-muted-foreground">Your company has no record for this edition yet. Track it to note whether we plan to go, and to record costs.</p>
            )}

            {participation && (
                <Link href={`/my-events/${seriesId}#year-${editionId}`} className="flex items-center gap-1.5 text-sm font-medium text-indigo-700 hover:underline dark:text-indigo-300">
                    People, lodging and review, year by year <ExternalLink className="h-3.5 w-3.5" />
                </Link>
            )}

            {linkedEvent && (
                <Link href={`/events/${linkedEvent}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-indigo-700 hover:underline dark:text-indigo-300">
                    Open the event workspace (tasks, leads, budget) <ExternalLink className="h-3.5 w-3.5" />
                </Link>
            )}

            {participation && (
                <div className="space-y-2 border-t border-border pt-4">
                    <div className="flex items-center justify-between">
                        <h3 className="text-sm font-semibold">Costs</h3>
                        <Button size="sm" variant="ghost" onClick={() => setCostDialog({ cost: null })}><Plus className="mr-1 h-3.5 w-3.5" />Add</Button>
                    </div>
                    {participation.costs.length === 0 ? (
                        <p className="text-sm text-muted-foreground">No costs recorded.</p>
                    ) : (
                        <ul className="divide-y divide-border">
                            {participation.costs.map((c) => (
                                <li key={c.id} className="group flex items-start justify-between gap-3 py-2">
                                    <div className="min-w-0">
                                        <p className="break-words text-sm">{c.item}</p>
                                        <p className="text-xs text-muted-foreground">
                                            {[c.vendor, PAYMENT_LABELS[c.payment_status], c.invoice_number && `Invoice ${c.invoice_number}`].filter(Boolean).join(' · ')}
                                        </p>
                                        {c.notes && <p className="text-xs text-muted-foreground">{c.notes}</p>}
                                    </div>
                                    <div className="flex shrink-0 items-center gap-1">
                                        <span className="text-sm font-medium tabular-nums">{formatMoney(Number(c.amount), c.currency)}</span>
                                        <button type="button" className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={`Edit ${c.item}`} onClick={() => setCostDialog({ cost: c })}><Pencil className="h-3.5 w-3.5" /></button>
                                        {isAdmin && (
                                            <button
                                                type="button"
                                                className="rounded p-1 text-muted-foreground hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950"
                                                aria-label={`Delete ${c.item}`}
                                                disabled={remove.isPending}
                                                onClick={() => { if (window.confirm(`Delete "${c.item}" (${formatMoney(Number(c.amount), c.currency)})? This cannot be undone.`)) remove.mutate(c.id) }}
                                            >
                                                <Trash2 className="h-3.5 w-3.5" />
                                            </button>
                                        )}
                                    </div>
                                </li>
                            ))}
                        </ul>
                    )}
                    {totals.length > 0 && (
                        <p className="flex justify-between border-t border-border pt-2 text-sm font-semibold">
                            <span>Total recorded</span>
                            <span className="tabular-nums">{totals.map((t) => formatMoney(t.amount, t.currency)).join(' + ')}</span>
                        </p>
                    )}
                </div>
            )}

            {editing && <ParticipationDialog open onOpenChange={setEditing} editionId={editionId} participation={participation} />}
            {costDialog && participation && (
                <CostDialog open onOpenChange={(o) => { if (!o) setCostDialog(null) }} participationId={participation.id} cost={costDialog.cost} />
            )}
        </section>
    )
}
