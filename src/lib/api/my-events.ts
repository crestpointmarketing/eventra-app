import { createClient } from '@/lib/supabase/client'
import { fetchAllRows } from '@/lib/api/pagination'
import type { AttendeeRole, AttendeeStatus, GoAgain, HistoryEdition, HistorySeries } from '@/lib/my-events/history'

// One query shape serves the list and the detail page: a series, its editions,
// and for each edition the company's participation with costs, people, stays
// and the review. Row-level security returns only this company's rows.

const SELECT = `id,name,organizer,categories,description,website_url,
editions:event_editions(id,name,year,start_date,end_date,date_precision,status,city,country,attendance_mode,
  participation:company_participations(id,participation_type,stage,owner_names,package_name,booth_number,outcome,lead_capture_method,decision_notes,relevance_score,event_id,updated_at,
    costs:participation_costs(id,item,amount,currency,vendor,contract_status,payment_status,invoice_number,notes,is_demo),
    attendees:participation_attendees(id,participation_id,user_id,name,role,status,trip_request_id,notes,is_demo,
      stays:attendee_stays(id,attendee_id,hotel_name,edition_hotel_id,check_in,check_out,occupants,nightly_rate_minor,total_minor,currency,confirmation_number,notes,is_demo)),
    reviews:participation_reviews(id,participation_id,rating,go_again,leads_captured,meetings_held,pipeline_minor,currency,went_well,to_improve,summary,is_demo)))`.replace(/\s+/g, '')

function one<T>(value: T | T[] | null | undefined): T | null {
    if (Array.isArray(value)) return value[0] ?? null
    return value ?? null
}
const num = (value: unknown) => (value === null || value === undefined ? null : Number(value))

function shape(row: any): HistorySeries {
    return {
        id: row.id, name: row.name, organizer: row.organizer, categories: row.categories ?? [], description: row.description, website_url: row.website_url,
        editions: (row.editions ?? []).map((e: any): HistoryEdition => {
            const p = one<any>(e.participation)
            return {
                ...e,
                participation: p && {
                    ...p,
                    costs: (p.costs ?? []).map((c: any) => ({ ...c, amount: Number(c.amount) })).sort((a: any, b: any) => a.item.localeCompare(b.item)),
                    attendees: (p.attendees ?? []).map((a: any) => ({
                        ...a,
                        stays: (a.stays ?? []).map((s: any) => ({ ...s, nightly_rate_minor: num(s.nightly_rate_minor), total_minor: num(s.total_minor) }))
                            .sort((x: any, y: any) => (x.check_in ?? '').localeCompare(y.check_in ?? '')),
                    })).sort((a: any, b: any) => a.name.localeCompare(b.name)),
                    review: (() => { const r = one<any>(p.reviews); return r && { ...r, pipeline_minor: num(r.pipeline_minor) } })(),
                    reviews: undefined,
                },
            }
        }),
    }
}

export async function fetchHistoryList(): Promise<HistorySeries[]> {
    const supabase = createClient()
    const rows = await fetchAllRows<any>((from, to) => supabase.from('event_series').select(SELECT).order('name').order('id').range(from, to))
        .catch(() => { throw new Error('Your event history could not be loaded. Refresh to try again.') })
    return rows.map(shape)
}

export async function fetchHistorySeries(id: string): Promise<HistorySeries | null> {
    const { data, error } = await createClient().from('event_series').select(SELECT).eq('id', id).maybeSingle()
    if (error) throw new Error('This event could not be loaded. Refresh to try again.')
    return data ? shape(data) : null
}

export interface TravelTotal { edition_id: string; currency: string; trips: number; planned_minor: number; actual_minor: number; unpriced: number }

/**
 * Approved trips per event year, as totals only. A member cannot read colleagues' trip
 * requests, so the database adds them up; an empty list when that is not available.
 */
export async function fetchTravelTotals(): Promise<TravelTotal[]> {
    const { data, error } = await (createClient() as any).rpc('edition_travel_totals')
    if (error || !Array.isArray(data)) return []
    return data.map((r: any) => ({ edition_id: r.edition_id, currency: r.currency, trips: Number(r.trips), planned_minor: Number(r.planned_minor ?? 0), actual_minor: Number(r.actual_minor ?? 0), unpriced: Number(r.unpriced ?? 0) }))
}

// --------------------------------------------------------------- writes ----
// Saving a row someone has reviewed makes it real: the demo mark is cleared.

const NOT_REMOVED = 'Only the person who added this, or an administrator, can remove it.'

export interface AttendeeInput { name: string; user_id: string | null; role: AttendeeRole; status: AttendeeStatus; notes: string | null }

export async function saveAttendee(participationId: string, attendeeId: string | null, input: AttendeeInput) {
    const supabase = createClient()
    const { data, error } = attendeeId
        ? await supabase.from('participation_attendees').update({ ...input, is_demo: false }).eq('id', attendeeId).select('id')
        : await supabase.from('participation_attendees').insert({ participation_id: participationId, ...input }).select('id')
    if (error?.code === '23505') throw new Error('This person is already on the list for this year.')
    if (error?.code === '23514') throw new Error('Pick a member of your company, or enter the name only.')
    if (error || !data?.length) throw new Error('The person could not be saved.')
}

export async function deleteAttendee(attendeeId: string) {
    const { data, error } = await createClient().from('participation_attendees').delete().eq('id', attendeeId).select('id')
    if (error) throw new Error('The person could not be removed.')
    if (!data?.length) throw new Error(NOT_REMOVED)
}

export interface StayInput {
    hotel_name: string
    edition_hotel_id: string | null
    check_in: string | null
    check_out: string | null
    occupants: number
    nightly_rate_minor: number | null
    total_minor: number | null
    currency: string
    confirmation_number: string | null
    notes: string | null
}

export async function saveStay(attendeeId: string, stayId: string | null, input: StayInput) {
    const supabase = createClient()
    const { data, error } = stayId
        ? await supabase.from('attendee_stays').update({ ...input, is_demo: false }).eq('id', stayId).select('id')
        : await supabase.from('attendee_stays').insert({ attendee_id: attendeeId, ...input }).select('id')
    if (error?.code === '23514') throw new Error('Check the stay: check-out must be after check-in, and amounts cannot be negative.')
    if (error || !data?.length) throw new Error('The stay could not be saved.')
}

export async function deleteStay(stayId: string) {
    const { data, error } = await createClient().from('attendee_stays').delete().eq('id', stayId).select('id')
    if (error) throw new Error('The stay could not be removed.')
    if (!data?.length) throw new Error(NOT_REMOVED)
}

export interface ReviewInput {
    rating: number | null
    go_again: GoAgain | null
    leads_captured: number | null
    meetings_held: number | null
    pipeline_minor: number | null
    currency: string
    went_well: string | null
    to_improve: string | null
    summary: string | null
}

export async function saveReview(participationId: string, reviewId: string | null, input: ReviewInput) {
    const supabase = createClient()
    const { data, error } = reviewId
        ? await supabase.from('participation_reviews').update({ ...input, is_demo: false }).eq('id', reviewId).select('id')
        : await supabase.from('participation_reviews').insert({ participation_id: participationId, ...input }).select('id')
    if (error?.code === '23505') throw new Error('A review already exists for this year. Reload to see it.')
    if (error || !data?.length) throw new Error('The review could not be saved.')
}
