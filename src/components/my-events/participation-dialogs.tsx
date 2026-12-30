'use client'

import { useState } from 'react'
import { useSaveCost, useSaveParticipation } from '@/hooks/useAtlas'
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
    type Participation,
    type ParticipationCost,
    type ParticipationStage,
    type ParticipationType,
    type PaymentStatus,
} from '@/lib/atlas/types'
import type { CostInput, ParticipationInput } from '@/lib/api/atlas'

// The company's own record for one year of an event: how it takes part, and what it
// spends. Edited from My Events; the library page only links here.

export type EditableParticipation = Pick<Participation, 'id' | 'updated_at' | 'participation_type' | 'stage' | 'owner_names' | 'package_name' | 'booth_number' | 'outcome' | 'lead_capture_method' | 'decision_notes' | 'relevance_score'>
export type EditableCost = Pick<ParticipationCost, 'id' | 'item' | 'amount' | 'currency' | 'vendor' | 'contract_status' | 'payment_status' | 'invoice_number' | 'notes'>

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

export function ParticipationDialog({ open, onOpenChange, editionId, participation }: { open: boolean; onOpenChange: (open: boolean) => void; editionId: string; participation: EditableParticipation | null }) {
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
                        <Field label="Owners"><Input value={form.owner_names} onChange={(e) => set({ owner_names: e.target.value })} placeholder="e.g. Ana Li; Bo Chen" maxLength={300} /></Field>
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

export function CostDialog({ open, onOpenChange, participationId, cost }: { open: boolean; onOpenChange: (open: boolean) => void; participationId: string; cost: EditableCost | null }) {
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
