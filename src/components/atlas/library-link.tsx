'use client'

import Link from 'next/link'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Library } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'

/** The library edition an event belongs to, through the company's participation or the seed link. */
async function editionForEvent(eventId: string): Promise<string | null> {
    const db = createClient()
    const [participation, legacy] = await Promise.all([
        db.from('company_participations').select('edition_id').eq('event_id', eventId).maybeSingle(),
        db.from('event_editions').select('id').eq('legacy_event_id', eventId).maybeSingle(),
    ])
    if (participation.error && legacy.error) throw new Error('The library could not be checked.')
    return participation.data?.edition_id ?? legacy.data?.id ?? null
}

const CHIP = 'text-xs font-normal px-2 py-1 border border-zinc-200 dark:border-zinc-700 rounded-md hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors flex items-center gap-1'

/** "Eventra Library" link on an event, or an action to add the event to the library. */
export function LibraryLink({ eventId }: { eventId: string }) {
    const queryClient = useQueryClient()
    const { data: editionId, isLoading } = useQuery({ queryKey: ['atlas', 'event-edition', eventId], queryFn: () => editionForEvent(eventId) })
    const add = useMutation({
        mutationFn: async () => {
            const { data, error } = await createClient().rpc('link_event_to_library', { p_event: eventId })
            if (error) throw new Error('The event could not be added to the library.')
            if (!data) throw new Error('Not added: the event needs a year (in its dates or name), or another event already holds this edition in the library.')
            return data as string
        },
        onSuccess: () => toast.success('Added to the Eventra Library'),
        onError: (e) => toast.error(e instanceof Error ? e.message : 'Try again.'),
        onSettled: () => queryClient.invalidateQueries({ queryKey: ['atlas'] }),
    })
    if (isLoading) return null
    if (editionId) return <Link href={`/library/${editionId}`} className={CHIP}><Library className="h-3 w-3" />Eventra Library</Link>
    return (
        <button type="button" className={CHIP} disabled={add.isPending} onClick={() => add.mutate()}>
            <Library className="h-3 w-3" />{add.isPending ? 'Adding…' : 'Add to Library'}
        </button>
    )
}
