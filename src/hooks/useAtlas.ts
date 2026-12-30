import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
    deleteCost,
    fetchAtlasEdition,
    fetchAtlasList,
    saveCost,
    saveParticipation,
    updateEdition,
    updateSeries,
    type CostInput,
    type EditionPatch,
    type ParticipationInput,
    type SeriesPatch,
} from '@/lib/api/atlas'
import type { Participation } from '@/lib/atlas/types'
import { refreshEventData } from '@/lib/query-refresh'

export function useAtlasList() {
    return useQuery({ queryKey: ['atlas', 'list'], queryFn: fetchAtlasList })
}

export function useAtlasEdition(id: string) {
    return useQuery({ queryKey: ['atlas', 'edition', id], queryFn: () => fetchAtlasEdition(id), enabled: !!id })
}

/** Every atlas write refreshes the list, the open detail page and the event views that show the same data. */
function useAtlasMutation<V>(fn: (vars: V) => Promise<void>, success: string) {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn: fn,
        onSuccess: () => toast.success(success),
        onError: (error) => toast.error(error instanceof Error ? error.message : 'Something went wrong. Try again.'),
        // Also events and My Events: a participation change is mirrored onto the linked event.
        onSettled: () => refreshEventData(queryClient),
    })
}

export function useUpdateEdition() {
    return useAtlasMutation((v: { id: string; updatedAt: string; patch: EditionPatch }) => updateEdition(v.id, v.updatedAt, v.patch), 'Event details saved')
}
export function useUpdateSeries() {
    return useAtlasMutation((v: { id: string; patch: SeriesPatch }) => updateSeries(v.id, v.patch), 'Series details saved')
}
export function useSaveParticipation() {
    return useAtlasMutation(
        (v: { editionId: string; existing: Pick<Participation, 'id' | 'updated_at'> | null; input: ParticipationInput }) => saveParticipation(v.editionId, v.existing, v.input),
        'Participation saved',
    )
}
export function useSaveCost() {
    return useAtlasMutation((v: { participationId: string; costId: string | null; input: CostInput }) => saveCost(v.participationId, v.costId, v.input), 'Cost saved')
}
export function useDeleteCost() {
    return useAtlasMutation((costId: string) => deleteCost(costId), 'Cost deleted')
}
