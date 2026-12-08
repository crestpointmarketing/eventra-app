import { BOOKING_LABELS, STATUS_LABELS, type BookingStatus, type TripStatus } from '@/lib/trips/plan'

const STATUS_STYLE: Record<TripStatus, string> = {
    draft: 'bg-muted text-muted-foreground',
    submitted: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
    approved: 'bg-indigo-100 text-indigo-900 dark:bg-indigo-950 dark:text-indigo-200',
    rejected: 'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200',
    returned: 'bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-200',
    booking: 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200',
    booked: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',
    cancelled: 'bg-muted text-muted-foreground line-through',
}
export function TripStatusBadge({ status }: { status: TripStatus }) {
    return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[status]}`}>{STATUS_LABELS[status]}</span>
}

const BOOKING_STYLE: Record<BookingStatus, string> = {
    planned: 'text-muted-foreground', booked: 'text-sky-700 dark:text-sky-300', paid: 'text-emerald-700 dark:text-emerald-300', cancelled: 'text-muted-foreground line-through',
}
export function BookingBadge({ status }: { status: BookingStatus }) {
    return <span className={`text-xs font-medium ${BOOKING_STYLE[status]}`}>{BOOKING_LABELS[status]}</span>
}
