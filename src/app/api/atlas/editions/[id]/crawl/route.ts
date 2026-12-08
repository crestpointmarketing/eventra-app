import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { guardAI } from '@/lib/api/guard'
import { createClient } from '@/lib/supabase/server'
import { refreshEditionFromSite } from '@/lib/atlas/crawl-worker'

export const maxDuration = 120

/** A member asks for one edition to be re-read from its official site now. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const denied = await guardAI(request)
    if (denied) return denied
    const { id } = await params
    if (!z.uuid().safeParse(id).success) return NextResponse.json({ error: 'Invalid event' }, { status: 400 })
    // Read through the member's own session first, so access rules decide what can be refreshed.
    const db = await createClient()
    const { data: { user } } = await db.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 })
    const { data: edition } = await db.from('event_editions').select('id').eq('id', id).maybeSingle()
    if (!edition) return NextResponse.json({ error: 'Event not found' }, { status: 404 })
    try {
        const result = await refreshEditionFromSite(id, user.id)
        if ('refused' in result) return NextResponse.json({ error: result.refused }, { status: 409 })
        return NextResponse.json(result)
    } catch (error) {
        return NextResponse.json({ error: error instanceof Error ? `The official site could not be read: ${error.message}` : 'The official site could not be read.' }, { status: 502 })
    }
}
