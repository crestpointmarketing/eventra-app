'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Check, Loader2, RefreshCw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { refreshFromSite, reviewChange } from '@/lib/api/atlas'
import { REQUIRED_FIELD_LABELS, safeHttpUrl } from '@/lib/atlas/types'
import { formatDateOnly } from '@/lib/date-only'

const LABELS: Record<string, string> = {
    ...REQUIRED_FIELD_LABELS, city: 'City', country: 'Country', venue_address: 'Venue address', expo_hours: 'Expo hours',
    expected_attendees: 'Expected attendees', exhibitor_count: 'Exhibitors', speaker_count: 'Speakers', track_count: 'Tracks',
    shipping_notes: 'Shipping', warehouse_address: 'Advance warehouse', venue_shipping_address: 'Direct-to-venue address',
    booth_inclusions: 'Booth includes', lead_capture_method: 'Lead capture', hotel_notes: 'Hotel', venue_rules: 'Venue rules',
}
export function changeLabel(fieldKey: string) {
    const field = fieldKey.includes('.') ? fieldKey.split('.')[1] : fieldKey
    return LABELS[field] ?? field.replace(/_/g, ' ')
}
function show(value: unknown) {
    if (value === null || value === undefined || value === '') return 'empty'
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return formatDateOnly(value)
    if (typeof value === 'number') return value.toLocaleString('en-US')
    return typeof value === 'string' ? value : JSON.stringify(value)
}
function ago(iso: string) {
    const days = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000)
    return days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`
}

export function ChangesReview({ changes, sources }: { changes: any[]; sources: Map<string, { url: string | null; title: string | null }> }) {
    const queryClient = useQueryClient()
    const review = useMutation({
        mutationFn: (v: { id: string; accept: boolean }) => reviewChange(v.id, v.accept),
        onSuccess: (_d, v) => toast.success(v.accept ? 'Change applied' : 'Change dismissed'),
        onError: (e) => toast.error(e instanceof Error ? e.message : 'Try again.'),
        onSettled: () => queryClient.invalidateQueries({ queryKey: ['atlas'] }),
    })
    if (!changes.length) return null
    return (
        <section aria-labelledby="changes" className="space-y-3 rounded-2xl border border-indigo-200 bg-indigo-50/60 p-4 dark:border-indigo-900 dark:bg-indigo-950/40">
            <h2 id="changes" className="text-sm font-semibold">The official site now says something different ({changes.length})</h2>
            <ul className="space-y-2">
                {changes.map((c) => {
                    const source = c.source_id ? sources.get(c.source_id) : undefined
                    const href = safeHttpUrl(source?.url)
                    const busy = review.isPending && review.variables?.id === c.id
                    return (
                        <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-3 text-sm">
                            <div className="min-w-0">
                                <p className="font-medium">{changeLabel(c.field_key)}{c.severity === 'high' && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-normal text-amber-800 dark:bg-amber-900 dark:text-amber-100">Important</span>}</p>
                                <p className="break-words"><span className="text-muted-foreground line-through">{show(c.old_value)}</span> → <span className="font-medium">{show(c.new_value)}</span></p>
                                {href && <a href={href} target="_blank" rel="noopener noreferrer" className="break-all text-xs text-indigo-700 hover:underline dark:text-indigo-300">{source?.title || href}</a>}
                            </div>
                            <div className="flex shrink-0 gap-2">
                                <Button size="sm" variant="outline" disabled={busy} onClick={() => review.mutate({ id: c.id, accept: false })}><X className="mr-1 h-3.5 w-3.5" />Keep current</Button>
                                <Button size="sm" disabled={busy} onClick={() => review.mutate({ id: c.id, accept: true })}>{busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Check className="mr-1 h-3.5 w-3.5" />}Use new value</Button>
                            </div>
                        </li>
                    )
                })}
            </ul>
        </section>
    )
}

export function SiteStatus({ editionId, lastCrawledAt, crawlError, hasWebsite }: { editionId: string; lastCrawledAt?: string | null; crawlError?: string | null; hasWebsite: boolean }) {
    const queryClient = useQueryClient()
    const refresh = useMutation({
        mutationFn: () => refreshFromSite(editionId),
        onSuccess: (r) => {
            if (!r.changedPages) toast.success(`Checked ${r.pages} page${r.pages === 1 ? '' : 's'}; nothing changed since the last visit.`)
            else toast.success([`Read ${r.changedPages} updated page${r.changedPages === 1 ? '' : 's'}`, r.filled && `filled ${r.filled} missing detail${r.filled === 1 ? '' : 's'}`, r.added && `added ${r.added} item${r.added === 1 ? '' : 's'}`, r.changes && `${r.changes} change${r.changes === 1 ? '' : 's'} to review`].filter(Boolean).join(', ') + '.')
        },
        onError: (e) => toast.error(e instanceof Error ? e.message : 'The official site could not be read.'),
        onSettled: () => queryClient.invalidateQueries({ queryKey: ['atlas'] }),
    })
    return (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span>
                {lastCrawledAt ? `Official site last read ${ago(lastCrawledAt)}` : hasWebsite ? 'Official site not read yet' : 'No official website on record'}
                {crawlError && <span className="text-red-600"> · last attempt failed: {crawlError}</span>}
            </span>
            {hasWebsite && (
                <button type="button" onClick={() => refresh.mutate()} disabled={refresh.isPending} className="inline-flex items-center gap-1 font-medium text-indigo-700 hover:underline disabled:opacity-60 dark:text-indigo-300">
                    <RefreshCw className={`h-3 w-3 ${refresh.isPending ? 'animate-spin' : ''}`} />{refresh.isPending ? 'Reading the site… up to a minute' : 'Refresh now'}
                </button>
            )}
        </div>
    )
}
