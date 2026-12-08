import { createClient } from '@/lib/supabase/client'
import { fetchAllRows } from '@/lib/api/pagination'
import type {
    AtlasEdition,
    AtlasSeries,
    Participation,
    ParticipationCost,
    ParticipationStage,
    ParticipationType,
} from '@/lib/atlas/types'

/** A one-to-one embed comes back as an object or a one-item array depending on how PostgREST sees the key. */
function one<T>(value: T | T[] | null | undefined): T | null {
    if (Array.isArray(value)) return value[0] ?? null
    return value ?? null
}

export class AtlasConflictError extends Error {
    constructor() {
        super('Someone else changed this record while you were editing. Reload to see the latest version, then try again.')
    }
}

// ------------------------------------------------------------------ list ---

export interface AtlasListRow extends AtlasEdition {
    series: Pick<AtlasSeries, 'id' | 'name' | 'organizer' | 'categories' | 'format'>
    participation: (Pick<Participation, 'id' | 'participation_type' | 'stage'> & { costs: Pick<ParticipationCost, 'amount' | 'currency'>[] }) | null
    missing: string[]
    /** Detected changes and parsed documents waiting for a person. */
    toReview: number
}

const EDITION_COLUMNS = 'id,series_id,edition_key,name,year,start_date,end_date,date_precision,city,country,venue,venue_address,attendance_mode,status,accepts_exhibitors,accepts_sponsors,edition_url,expo_hours,timezone,legacy_event_id,updated_at'

export async function fetchAtlasList(): Promise<AtlasListRow[]> {
    const supabase = createClient()
    const [rows, missing, changes, documents] = await Promise.all([
        fetchAllRows<any>((from, to) => supabase
            .from('event_editions')
            .select(`${EDITION_COLUMNS},series:event_series(id,name,organizer,categories,format),participation:company_participations(id,participation_type,stage,costs:participation_costs(amount,currency))`)
            .order('start_date', { ascending: true, nullsFirst: false })
            .order('id')
            .range(from, to)),
        fetchAllRows<{ edition_id: string; missing: string[] }>((from, to) => supabase
            .from('atlas_missing_required')
            .select('edition_id,missing')
            .order('edition_id')
            .range(from, to)),
        fetchAllRows<{ edition_id: string }>((from, to) => supabase.from('edition_changes').select('edition_id').eq('status', 'pending').order('id').range(from, to)),
        fetchAllRows<{ edition_id: string }>((from, to) => supabase.from('edition_documents').select('edition_id').eq('parse_status', 'review').order('id').range(from, to)),
    ]).catch(() => { throw new Error('The event atlas could not be loaded. Refresh to try again.') })
    const missingById = new Map(missing.map((m) => [m.edition_id, m.missing ?? []]))
    const reviewById = new Map<string, number>()
    for (const r of [...changes, ...documents]) reviewById.set(r.edition_id, (reviewById.get(r.edition_id) ?? 0) + 1)
    return rows.map((r) => ({
        ...r,
        series: one(r.series),
        participation: one(r.participation),
        missing: missingById.get(r.id) ?? [],
        toReview: reviewById.get(r.id) ?? 0,
    }))
}

// ---------------------------------------------------------------- detail ---

export interface AtlasDetail {
    edition: AtlasEdition
    series: AtlasSeries
    siblings: (Pick<AtlasEdition, 'id' | 'name' | 'year' | 'start_date' | 'end_date' | 'date_precision' | 'status' | 'city' | 'country' | 'attendance_mode'> & { participation: Pick<Participation, 'participation_type' | 'stage'> | null })[]
    participation: Participation | null
    missing: string[]
    audience: Record<string, any> | null
    logistics: Record<string, any> | null
    packages: any[]
    deadlines: any[]
    tickets: any[]
    exhibitors: any[]
    speakers: any[]
    sessions: any[]
    contacts: any[]
    documents: any[]
    news: any[]
    facts: any[]
    changes: any[]
    hotels: { name: string }[]
}

export async function fetchAtlasEdition(id: string): Promise<AtlasDetail | null> {
    const supabase = createClient()
    const { data: edition, error } = await supabase.from('event_editions').select(`${EDITION_COLUMNS},last_crawled_at,next_crawl_at,crawl_error`).eq('id', id).maybeSingle()
    if (error) throw new Error('This event could not be loaded. Refresh to try again.')
    if (!edition) return null
    const ITEM = '*,source:sources(id,title,url,source_type)'
    const byEdition = (table: string, columns = '*') => supabase.from(table).select(columns).eq('edition_id', id)
    const results = await Promise.all([
        supabase.from('event_series').select('*').eq('id', edition.series_id).single(),
        supabase.from('event_editions').select('id,name,year,start_date,end_date,date_precision,status,city,country,attendance_mode,participation:company_participations(participation_type,stage)').eq('series_id', edition.series_id).order('year').order('start_date'),
        byEdition('company_participations', '*,costs:participation_costs(*)').maybeSingle(),
        supabase.from('atlas_missing_required').select('missing').eq('edition_id', id).maybeSingle(),
        byEdition('edition_audience').maybeSingle(),
        byEdition('edition_logistics').maybeSingle(),
        byEdition('sponsor_packages', ITEM).order('sort_order').order('name'),
        byEdition('edition_deadlines', ITEM).order('due_date'),
        byEdition('ticket_types', ITEM).order('price', { ascending: true, nullsFirst: false }),
        byEdition('edition_exhibitors').order('company_name'),
        byEdition('edition_speakers').order('is_keynote', { ascending: false }).order('name'),
        byEdition('edition_sessions').order('starts_at').limit(200),
        supabase.from('organizer_contacts').select(ITEM).or(`edition_id.eq.${edition.id},series_id.eq.${edition.series_id}`).order('name'),
        byEdition('edition_documents', '*,source:sources(id,title,url,storage_path,source_type,visibility)').order('created_at', { ascending: false }),
        byEdition('edition_news').order('published_at', { ascending: false, nullsFirst: false }),
        byEdition('edition_facts', '*,source:sources(id,title,url,source_type,visibility)').order('extracted_at', { ascending: false }),
        byEdition('edition_changes').eq('status', 'pending').order('detected_at', { ascending: false }),
        byEdition('edition_hotels', 'id,name').order('sort_order'),
    ])
    const failed = results.find((r) => r.error)
    if (failed) throw new Error('Part of this event could not be loaded. Refresh to try again.')
    const withSource = (rows: any[] | null) => (rows ?? []).map((r) => ({ ...r, source: one(r.source) }))
    const [series, siblings, participation, missing, audience, logistics, packages, deadlines, tickets, exhibitors, speakers, sessions, contacts, documents, news, facts, changes, hotels] = results.map((r) => r.data as any)
    return {
        edition: edition as AtlasEdition,
        series,
        siblings: (siblings ?? []).map((s: any) => ({ ...s, participation: one(s.participation) })),
        participation: participation ? { ...participation, costs: (participation.costs ?? []).sort((a: ParticipationCost, b: ParticipationCost) => a.item.localeCompare(b.item)) } : null,
        missing: missing?.missing ?? [],
        audience, logistics,
        packages: withSource(packages), deadlines: withSource(deadlines), tickets: withSource(tickets),
        exhibitors: exhibitors ?? [], speakers: speakers ?? [], sessions: sessions ?? [],
        contacts: withSource(contacts), documents: documents ?? [], news: news ?? [],
        facts: (facts ?? []).map((f: any) => ({ ...f, source: one(f.source) })),
        changes: changes ?? [],
        hotels: hotels ?? [],
    }
}

// --------------------------------------------------------------- writes ----

export type EditionPatch = Partial<Pick<AtlasEdition,
    'start_date' | 'end_date' | 'date_precision' | 'city' | 'country' | 'venue' | 'venue_address' | 'attendance_mode' | 'status' |
    'accepts_exhibitors' | 'accepts_sponsors' | 'edition_url' | 'expo_hours' | 'timezone'>>
export type SeriesPatch = Partial<Pick<AtlasSeries, 'name' | 'organizer' | 'website_url' | 'frequency' | 'format' | 'categories' | 'description'>>

/** Updates only if nobody changed the row since it was loaded. */
export async function updateEdition(id: string, expectedUpdatedAt: string, patch: EditionPatch) {
    const { data, error } = await createClient().from('event_editions').update(patch).eq('id', id).eq('updated_at', expectedUpdatedAt).select('id')
    if (error) throw new Error(error.code === '23514' ? 'Check the dates: the end date cannot be before the start date.' : 'The event could not be saved.')
    if (!data?.length) throw new AtlasConflictError()
    await recordManualFacts(id, patch)
}

export async function updateSeries(id: string, patch: SeriesPatch) {
    const { data, error } = await createClient().from('event_series').update(patch).eq('id', id).select('id')
    if (error || !data?.length) throw new Error('The series details could not be saved.')
}

/**
 * A manual edit becomes the current value of each field it touches, with the editor recorded,
 * so the evidence list shows who changed what. Earlier values stay as history.
 */
async function recordManualFacts(editionId: string, patch: Record<string, unknown>) {
    const supabase = createClient()
    const { data: auth } = await supabase.auth.getUser()
    const fields = Object.keys(patch)
    if (!fields.length) return
    await supabase.from('edition_facts').update({ is_current: false }).eq('edition_id', editionId).in('field_key', fields).eq('is_current', true)
    await supabase.from('edition_facts').insert(fields.map((field) => ({
        edition_id: editionId,
        field_key: field,
        value: patch[field] ?? null,
        quote: 'Entered manually in Eventra',
        verified_at: new Date().toISOString(),
        verified_by: auth.user?.id ?? null,
    })))
}

export interface ParticipationInput {
    participation_type: ParticipationType
    stage: ParticipationStage
    owner_names: string | null
    package_name: string | null
    booth_number: string | null
    outcome: string | null
    lead_capture_method: string | null
    decision_notes: string | null
    relevance_score: number | null
}

export async function saveParticipation(editionId: string, existing: Pick<Participation, 'id' | 'updated_at'> | null, input: ParticipationInput) {
    const supabase = createClient()
    if (!existing) {
        const { error } = await supabase.from('company_participations').insert({ edition_id: editionId, ...input })
        if (error) throw new Error(error.code === '23505' ? 'A participation record already exists for this event. Reload to see it.' : 'The participation could not be saved.')
        return
    }
    const { data, error } = await supabase.from('company_participations').update(input).eq('id', existing.id).eq('updated_at', existing.updated_at).select('id')
    if (error) throw new Error('The participation could not be saved.')
    if (!data?.length) throw new AtlasConflictError()
}

export interface CostInput {
    item: string
    amount: number
    currency: string
    vendor: string | null
    contract_status: string | null
    payment_status: ParticipationCost['payment_status']
    invoice_number: string | null
    notes: string | null
}

export async function saveCost(participationId: string, costId: string | null, input: CostInput) {
    const supabase = createClient()
    const query = costId
        ? supabase.from('participation_costs').update(input).eq('id', costId).select('id')
        : supabase.from('participation_costs').insert({ participation_id: participationId, ...input }).select('id')
    const { data, error } = await query
    if (error || !data?.length) throw new Error('The cost could not be saved. Check the amount and currency.')
}

/** Row-level security silently deletes nothing for non-administrators; report that instead of pretending. */
export async function deleteCost(costId: string) {
    const { data, error } = await createClient().from('participation_costs').delete().eq('id', costId).select('id')
    if (error) throw new Error('The cost could not be deleted.')
    if (!data?.length) throw new Error('Only administrators can delete costs.')
}

/** Accept or dismiss a change the crawler found on the official site. */
export async function reviewChange(changeId: string, accept: boolean) {
    const { error } = await createClient().rpc('review_atlas_change', { p_change: changeId, p_accept: accept })
    if (!error) return
    if (error.code === '40001') throw new Error('This change was already reviewed. Reload to see the latest data.')
    if (error.code === '23514') throw new Error('This change conflicts with other details (for example the end date would be before the start date). Fix the dates first.')
    throw new Error('The change could not be saved. Nothing was changed.')
}

export interface RefreshResult { pages: number; changedPages: number; filled: number; changes: number; added: number }

/** Re-read the edition's official website now. */
export async function refreshFromSite(editionId: string): Promise<RefreshResult> {
    const response = await fetch(`/api/atlas/editions/${editionId}/crawl`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(body.error || 'The official site could not be read. Try again later.')
    return body as RefreshResult
}
