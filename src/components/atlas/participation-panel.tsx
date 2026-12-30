'use client'

import Link from 'next/link'
import { ExternalLink } from 'lucide-react'
import { ParticipationBadge } from '@/components/atlas/atlas-badges'
import { costTotals, formatMoney, type Participation } from '@/lib/atlas/types'

/**
 * The library is about the event alone. This card only says whether the company has a
 * record for this edition and links to My Events, where that record is kept and edited.
 */
export function ParticipationPanel({ editionId, seriesId, participation, eventId }: { editionId: string; seriesId: string; participation: Participation | null; eventId: string | null }) {
    const totals = participation ? costTotals(participation.costs) : []
    const linkedEvent = participation?.event_id ?? eventId
    const link = 'flex items-center gap-1.5 text-sm font-medium text-indigo-700 hover:underline dark:text-indigo-300'

    return (
        <section aria-labelledby="participation-title" className="space-y-3 rounded-2xl border border-border bg-card p-5">
            <div className="space-y-1">
                <h2 id="participation-title" className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Your company</h2>
                <ParticipationBadge participation={participation} />
            </div>
            {participation ? (
                <dl className="space-y-1.5 text-sm">
                    {participation.owner_names && <div className="flex gap-2"><dt className="w-20 shrink-0 text-muted-foreground">Owners</dt><dd>{participation.owner_names}</dd></div>}
                    <div className="flex gap-2"><dt className="w-20 shrink-0 text-muted-foreground">Costs</dt><dd className="tabular-nums">{totals.length ? totals.map((t) => formatMoney(t.amount, t.currency)).join(' + ') : 'None recorded'}</dd></div>
                </dl>
            ) : (
                <p className="text-sm text-muted-foreground">Your company has no record for this edition yet.</p>
            )}
            <Link href={`/my-events/${seriesId}#year-${editionId}`} className={link}>
                {participation ? 'Decision, costs, people and review in My Events' : 'Track this event in My Events'} <ExternalLink className="h-3.5 w-3.5" />
            </Link>
            {linkedEvent && (
                <Link href={`/events/${linkedEvent}`} className={link}>
                    Tasks and files for this event <ExternalLink className="h-3.5 w-3.5" />
                </Link>
            )}
        </section>
    )
}
