import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
    deleteAttendee,
    deleteStay,
    fetchHistoryList,
    fetchHistorySeries,
    saveAttendee,
    saveReview,
    saveStay,
    type AttendeeInput,
    type ReviewInput,
    type StayInput,
} from '@/lib/api/my-events'

export function useHistoryList() {
    return useQuery({ queryKey: ['my-events', 'list'], queryFn: fetchHistoryList })
}
export function useHistorySeries(id: string) {
    return useQuery({ queryKey: ['my-events', 'series', id], queryFn: () => fetchHistorySeries(id), enabled: !!id })
}

/** Every write refreshes the list and the open event. Costs are edited in the library panel, so that cache is refreshed too. */
function useHistoryMutation<V>(fn: (vars: V) => Promise<void>, success: string) {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: fn,
        onSuccess: () => toast.success(success),
        onError: (error) => toast.error(error instanceof Error ? error.message : 'Something went wrong. Try again.'),
        onSettled: () => {
            queryClient.invalidateQueries({ queryKey: ['my-events'] })
            queryClient.invalidateQueries({ queryKey: ['atlas'] })
        },
    })
}

export const useSaveAttendee = () => useHistoryMutation((v: { participationId: string; attendeeId: string | null; input: AttendeeInput }) => saveAttendee(v.participationId, v.attendeeId, v.input), 'Person saved')
export const useDeleteAttendee = () => useHistoryMutation((id: string) => deleteAttendee(id), 'Person removed')
export const useSaveStay = () => useHistoryMutation((v: { attendeeId: string; stayId: string | null; input: StayInput }) => saveStay(v.attendeeId, v.stayId, v.input), 'Stay saved')
export const useDeleteStay = () => useHistoryMutation((id: string) => deleteStay(id), 'Stay removed')
export const useSaveReview = () => useHistoryMutation((v: { participationId: string; reviewId: string | null; input: ReviewInput }) => saveReview(v.participationId, v.reviewId, v.input), 'Review saved')
