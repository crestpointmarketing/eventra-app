import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { fetchEditionHotels, fetchTravelSetup, fetchTrip, fetchTrips } from '@/lib/api/trips'

export function useTravelSetup() {
    return useQuery({ queryKey: ['travel-setup'], queryFn: fetchTravelSetup, staleTime: 60_000 })
}
export function useTrips() {
    return useQuery({ queryKey: ['trips', 'list'], queryFn: fetchTrips })
}
export function useTrip(id: string) {
    return useQuery({ queryKey: ['trips', 'detail', id], queryFn: () => fetchTrip(id), enabled: !!id })
}
export function useEditionHotels(editionId: string | null | undefined) {
    return useQuery({ queryKey: ['edition-hotels', editionId], queryFn: () => fetchEditionHotels(editionId!), enabled: !!editionId })
}

/**
 * Every trip write refreshes trips, travel settings and hotels, so the list,
 * the open trip and the navigation counts agree. Failures keep the form as typed.
 */
export function useTripMutation<V, R = unknown>(fn: (vars: V) => Promise<R>, success?: string | ((result: R, vars: V) => string | null)) {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: fn,
        onSuccess: (result, vars) => {
            const message = typeof success === 'function' ? success(result, vars) : success
            if (message) toast.success(message)
        },
        onError: (error) => toast.error(error instanceof Error ? error.message : 'Something went wrong. Try again.'),
        onSettled: () => {
            queryClient.invalidateQueries({ queryKey: ['trips'] })
            queryClient.invalidateQueries({ queryKey: ['travel-setup'] })
            queryClient.invalidateQueries({ queryKey: ['edition-hotels'] })
        },
    })
}

/** Badge counts for the navigation: requests waiting for my decision, and approved trips to book if I am the payer. */
export function useTripCounts() {
    const setup = useTravelSetup()
    const trips = useTrips()
    const me = setup.data?.me
    const list = trips.data ?? []
    const toApprove = list.filter((t) => t.status === 'submitted' && t.approver_id === me && t.traveler_id !== me).length
    const toBook = setup.data && (setup.data.isPayer || setup.data.isAdmin)
        ? list.filter((t) => t.status === 'approved' || t.status === 'booking').length
        : 0
    return { toApprove, toBook, total: toApprove + toBook }
}
