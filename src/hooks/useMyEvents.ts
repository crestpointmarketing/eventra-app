import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
    deleteAttendee,
    deleteStay,
    fetchHistoryList,
    fetchHistorySeries,
    fetchTravelTotals,
    saveAttendee,
    saveReview,
    saveStay,
    type AttendeeInput,
    type ReviewInput,
    type StayInput,
} from '@/lib/api/my-events'
import { refreshEventData } from '@/lib/query-refresh'

export function useHistoryList() {
    return useQuery({ queryKey: ['my-events', 'list'], queryFn: fetchHistoryList })
}
export function useHistorySeries(id: string) {
    return useQuery({ queryKey: ['my-events', 'series', id], queryFn: () => fetchHistorySeries(id), enabled: !!id })
}

/** Approved travel per event year, added up for the whole company. */
export function useTravelTotals() {
    return useQuery({ queryKey: ['my-events', 'travel-totals'], queryFn: fetchTravelTotals, staleTime: 60_000 })
}

/** Every write refreshes My Events, the library (costs are edited there) and the event views. */
function useHistoryMutation<V>(fn: (vars: V) => Promise<void>, success: string) {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: fn,
        onSuccess: () => toast.success(success),
        onError: (error) => toast.error(error instanceof Error ? error.message : 'Something went wrong. Try again.'),
        onSettled: () => refreshEventData(queryClient),
    })
}

export const useSaveAttendee = () => useHistoryMutation((v: { participationId: string; attendeeId: string | null; input: AttendeeInput }) => saveAttendee(v.participationId, v.attendeeId, v.input), 'Person saved')
export const useDeleteAttendee = () => useHistoryMutation((id: string) => deleteAttendee(id), 'Person removed')
export const useSaveStay = () => useHistoryMutation((v: { attendeeId: string; stayId: string | null; input: StayInput }) => saveStay(v.attendeeId, v.stayId, v.input), 'Stay saved')
export const useDeleteStay = () => useHistoryMutation((id: string) => deleteStay(id), 'Stay removed')
export const useSaveReview = () => useHistoryMutation((v: { participationId: string; reviewId: string | null; input: ReviewInput }) => saveReview(v.participationId, v.reviewId, v.input), 'Review saved')
