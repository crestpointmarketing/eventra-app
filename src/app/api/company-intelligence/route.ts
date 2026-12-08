import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

/**
 * The company's shared profile (one per company). Members read and edit it;
 * the database scopes it to the caller's company and records who changed it last.
 */

/** Fields a client may write. Anything else in the body (ids, company, owner) is ignored. */
const WRITABLE = [
    'company_description', 'core_products', 'target_industries', 'company_stage', 'compliance_requirements', 'primary_market',
    'primary_business_goal', 'icp_data', 'typical_deal_size', 'typical_deal_size_min', 'typical_deal_size_max', 'sales_cycle_length',
    'key_differentiators', 'strategic_notes', 'followup_style', 'risk_tolerance', 'ai_behaviors', 'tone_preference', 'ai_strategic_notes',
] as const
const MAX_BODY = 100_000

export async function GET() {
    const db = await createClient()
    const { data: { user } } = await db.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 })
    const { data, error } = await db.from('company_intelligence').select('*').maybeSingle()
    if (error) return NextResponse.json({ error: 'The company profile could not be loaded.' }, { status: 500 })
    return NextResponse.json({ intelligence: data, isNew: !data })
}

export async function PUT(request: NextRequest) {
    const db = await createClient()
    const { data: { user } } = await db.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 })
    const raw = await request.text()
    if (raw.length > MAX_BODY) return NextResponse.json({ error: 'The profile is too long to save.' }, { status: 413 })
    let body: Record<string, unknown>
    try {
        body = JSON.parse(raw)
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error()
    } catch {
        return NextResponse.json({ error: 'Request body must be a JSON object' }, { status: 400 })
    }
    const isDraft = body.isDraft !== false
    const row: Record<string, unknown> = { is_draft: isDraft }
    for (const key of WRITABLE) if (key in body) row[key] = body[key]

    const { data: existing, error: readError } = await db.from('company_intelligence').select('id').maybeSingle()
    if (readError) return NextResponse.json({ error: 'The company profile could not be loaded.' }, { status: 500 })
    const { data, error } = existing
        ? await db.from('company_intelligence').update(row).eq('id', existing.id).select().single()
        : await db.from('company_intelligence').insert(row).select().single()
    if (error) {
        const status = error.code === '42501' ? 403 : error.code === '22P02' || error.code === '23514' ? 400 : 500
        return NextResponse.json({ error: status === 403 ? 'Your account is not part of a company yet.' : status === 400 ? 'Some values are not valid. Check the form and try again.' : 'The company profile could not be saved.' }, { status })
    }
    return NextResponse.json({ intelligence: data, message: isDraft ? 'Draft saved' : 'Company profile saved for your team' })
}
