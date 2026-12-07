import { AlertTriangle } from 'lucide-react'
import {
    PARTICIPATION_LABELS,
    STAGE_LABELS,
    STATUS_LABELS,
    TOOK_PART,
    type EditionStatus,
    type ParticipationStage,
    type ParticipationType,
} from '@/lib/atlas/types'
import { cn } from '@/lib/utils'

const pill = 'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium'

export function participationTone(type: ParticipationType, stage: ParticipationStage) {
    if (TOOK_PART.includes(type)) {
        return stage === 'completed' || stage === 'paid'
            ? 'bg-green-50 text-green-800 dark:bg-green-950 dark:text-green-200'
            : 'bg-indigo-50 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200'
    }
    if (type === 'watching') {
        return stage === 'pending'
            ? 'bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200'
            : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300'
    }
    return 'bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400'
}

/** "Sponsor · Completed", "Watching · Deciding", or "Not tracked" when there is no record. */
export function ParticipationBadge({ participation, className }: { participation: { participation_type: ParticipationType; stage: ParticipationStage } | null; className?: string }) {
    if (!participation) return <span className={cn(pill, 'border border-dashed border-border text-muted-foreground', className)}>Not tracked</span>
    const { participation_type: type, stage } = participation
    const showStage = type !== 'declined' && type !== 'withdrawn' && type !== 'not_pursued' && !(type === 'watching' && stage === 'initial')
    return (
        <span className={cn(pill, participationTone(type, stage), className)}>
            {PARTICIPATION_LABELS[type]}
            {showStage && <span className="opacity-75">· {STAGE_LABELS[stage]}</span>}
        </span>
    )
}

export function StatusBadge({ status }: { status: EditionStatus | null }) {
    if (!status) return <span className={cn(pill, 'border border-dashed border-border text-muted-foreground')}>Status unknown</span>
    const tone = status === 'cancelled'
        ? 'bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-200'
        : status === 'tba'
            ? 'bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200'
            : 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200'
    return <span className={cn(pill, tone)}>{STATUS_LABELS[status]}</span>
}

export function ReviewBadge({ count }: { count: number }) {
    if (!count) return null
    return <span className={cn(pill, 'bg-indigo-50 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200')} title="Detected changes or parsed documents waiting for review">{count} to review</span>
}

export function MissingBadge({ count }: { count: number }) {
    if (!count) return null
    return (
        <span className={cn(pill, 'bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200')} title="Required information still missing">
            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
            {count} to fill
        </span>
    )
}
