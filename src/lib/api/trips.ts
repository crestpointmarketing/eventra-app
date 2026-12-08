import { createClient } from '@/lib/supabase/client'
import type { BookingStatus, TravelPolicy, TripItemKind, TripPurpose, TripStatus } from '@/lib/trips/plan'

/** A one-to-one embed comes back as an object or a one-item array depending on how PostgREST sees the key. */
function one<T>(value: T | T[] | null | undefined): T | null {
    if (Array.isArray(value)) return value[0] ?? null
    return value ?? null
}

/** Database errors carry the reason written in the SQL functions; show that, never a stack. */
function problem(error: { message?: string; code?: string } | null, fallback: string): Error {
    if (!error) return new Error(fallback)
    if (error.code === '42501' || error.code === '23514' || error.code === '40001' || error.code === 'P0002' || error.code === 'P0001') {
        return new Error(error.message || fallback)
    }
    if (error.code === '23505') return new Error('You already have a live trip request for this event. Open it from Trips instead.')
    return new Error(fallback)
}

// ----------------------------------------------------------------- setup ---

export interface OrgMember { user_id: string; name: string; email: string; role: 'member' | 'admin'; supervisor_user_id: string | null; home_city: string | null; home_airport: string | null }
export interface TravelSetup {
    me: string
    organization: { id: string; name: string; currency: string; payer_user_id: string | null }
    policy: TravelPolicy & { organization_id: string }
    members: OrgMember[]
    isAdmin: boolean
    isPayer: boolean
}

export async function fetchTravelSetup(): Promise<TravelSetup> {
    const db = createClient()
    const { data: { user } } = await db.auth.getUser()
    if (!user) throw new Error('Please sign in again.')
    const [org, policy, members] = await Promise.all([
        db.from('organizations').select('id,name,currency,payer_user_id').maybeSingle(),
        db.from('travel_policies').select('organization_id,hotel_nightly_cap_minor,meal_daily_minor,currency,flexible_days').maybeSingle(),
        db.rpc('list_org_members'),
    ])
    if (org.error || members.error || policy.error) throw new Error('Travel settings could not be loaded. Refresh to try again.')
    if (!org.data) throw new Error('Your account is not part of a company yet. Ask an administrator for access.')
    const list = (members.data ?? []) as OrgMember[]
    const policyRow = policy.data ?? { organization_id: org.data.id, hotel_nightly_cap_minor: 20000, meal_daily_minor: 5000, currency: org.data.currency, flexible_days: 2 }
    return {
        me: user.id,
        organization: org.data,
        policy: { ...policyRow, hotel_nightly_cap_minor: Number(policyRow.hotel_nightly_cap_minor), meal_daily_minor: Number(policyRow.meal_daily_minor) },
        members: list,
        isAdmin: list.some((m) => m.user_id === user.id && m.role === 'admin'),
        isPayer: org.data.payer_user_id === user.id,
    }
}

export async function saveMyTravelProfile(userId: string, input: { home_city: string | null; home_airport: string | null }) {
    const airport = input.home_airport?.trim().toUpperCase() || null
    if (airport && !/^[A-Z]{3}$/.test(airport)) throw new Error('Airport codes are three letters, like DFW.')
    const db = createClient()
    const { data: existing } = await db.from('member_settings').select('user_id').eq('user_id', userId).maybeSingle()
    const row = { home_city: input.home_city?.trim() || null, home_airport: airport }
    const { error } = existing
        ? await db.from('member_settings').update(row).eq('user_id', userId)
        : await db.from('member_settings').insert({ user_id: userId, ...row })
    if (error) throw problem(error, 'Your travel profile could not be saved.')
}

export async function saveSupervisor(userId: string, supervisorId: string | null) {
    const db = createClient()
    const { data: existing } = await db.from('member_settings').select('user_id').eq('user_id', userId).maybeSingle()
    const { error } = existing
        ? await db.from('member_settings').update({ supervisor_user_id: supervisorId }).eq('user_id', userId)
        : await db.from('member_settings').insert({ user_id: userId, supervisor_user_id: supervisorId })
    if (error) throw problem(error, 'The supervisor could not be saved.')
}

export async function savePolicy(organizationId: string, input: { hotel_nightly_cap_minor: number; meal_daily_minor: number; flexible_days: number }) {
    const db = createClient()
    const { data: { user } } = await db.auth.getUser()
    const { data, error } = await db.from('travel_policies')
        .upsert({ organization_id: organizationId, ...input, updated_by: user?.id ?? null }, { onConflict: 'organization_id' })
        .select('organization_id')
    if (error || !data?.length) throw problem(error, 'Only an administrator can change the travel policy.')
}

export async function savePayer(organizationId: string, payerId: string | null) {
    const { data, error } = await createClient().from('organizations').update({ payer_user_id: payerId }).eq('id', organizationId).select('id')
    if (error || !data?.length) throw problem(error, 'Only an administrator can choose the payer.')
}

// ----------------------------------------------------------------- trips ---

export interface TripItem {
    id: string
    trip_request_id: string
    kind: TripItemKind
    label: string
    details: Record<string, string | number | null>
    quantity: number
    unit_minor: number | null
    occupants: number
    amount_minor: number | null
    currency: string
    ticket_type_id: string | null
    hotel_id: string | null
    uses_included_pass: boolean
    url: string | null
    booking_status: BookingStatus
    actual_minor: number | null
    confirmation_ref: string | null
    booking_note: string | null
    booked_at: string | null
    paid_at: string | null
    sort_order: number
    updated_at: string
}
export interface TripApproval { id: string; version: number; total_minor: number | null; currency: string; over_policy: boolean; approver_id: string | null; decision: 'approved' | 'rejected' | 'returned'; note: string | null; decided_at: string }
export interface TripEdition { id: string; name: string; year: number; start_date: string | null; end_date: string | null; date_precision: string | null; city: string | null; country: string | null; venue: string | null; venue_address: string | null }
export interface Trip {
    id: string
    organization_id: string
    edition_id: string
    event_id: string | null
    traveler_id: string
    purpose: TripPurpose
    depart_on: string | null
    return_on: string | null
    origin_city: string | null
    origin_airport: string | null
    status: TripStatus
    version: number
    approver_id: string | null
    submitted_at: string | null
    decided_at: string | null
    decision_note: string | null
    total_minor: number | null
    currency: string
    over_policy: boolean
    over_policy_reason: string | null
    date_reason: string | null
    notes: string | null
    created_at: string
    updated_at: string
    edition: TripEdition | null
    items: TripItem[]
    approvals: TripApproval[]
}

const TRIP_COLUMNS = '*,edition:event_editions(id,name,year,start_date,end_date,date_precision,city,country,venue,venue_address)'
const numberish = (v: unknown) => (v === null || v === undefined ? null : Number(v))
function normalizeItem(i: any): TripItem {
    return { ...i, quantity: Number(i.quantity), unit_minor: numberish(i.unit_minor), amount_minor: numberish(i.amount_minor), actual_minor: numberish(i.actual_minor), details: i.details ?? {} }
}
function normalizeTrip(t: any): Trip {
    return {
        ...t, total_minor: numberish(t.total_minor), edition: one(t.edition),
        items: (t.items ?? []).map(normalizeItem).sort((a: TripItem, b: TripItem) => a.sort_order - b.sort_order || a.label.localeCompare(b.label)),
        approvals: (t.approvals ?? []).map((a: any) => ({ ...a, total_minor: numberish(a.total_minor) })).sort((a: TripApproval, b: TripApproval) => b.decided_at.localeCompare(a.decided_at)),
    }
}

/** Every trip the signed-in member may see: their own, those sent to them, and (payer/admin) the company's. */
export async function fetchTrips(): Promise<Trip[]> {
    const { data, error } = await createClient().from('trip_requests')
        .select(`${TRIP_COLUMNS},items:trip_request_items(*)`).order('created_at', { ascending: false }).limit(500)
    if (error) throw new Error('Trips could not be loaded. Refresh to try again.')
    return (data ?? []).map((t) => normalizeTrip({ ...t, approvals: [] }))
}

export async function fetchTrip(id: string): Promise<Trip | null> {
    const { data, error } = await createClient().from('trip_requests')
        .select(`${TRIP_COLUMNS},items:trip_request_items(*),approvals:trip_approvals(*)`).eq('id', id).maybeSingle()
    if (error) throw new Error('This trip could not be loaded. Refresh to try again.')
    return data ? normalizeTrip(data) : null
}

export interface NewTripInput { edition_id: string; purpose: TripPurpose; depart_on: string | null; return_on: string | null; origin_city: string | null; origin_airport: string | null }
export async function createTrip(input: NewTripInput): Promise<string> {
    const { data, error } = await createClient().from('trip_requests').insert(input).select('id').single()
    if (error || !data) throw problem(error, 'The trip could not be created.')
    return data.id
}

export type TripPatch = Partial<Pick<Trip, 'purpose' | 'depart_on' | 'return_on' | 'origin_city' | 'origin_airport' | 'date_reason' | 'notes'>>
export async function updateTrip(id: string, patch: TripPatch) {
    if (patch.origin_airport) {
        patch.origin_airport = patch.origin_airport.trim().toUpperCase()
        if (!/^[A-Z]{3}$/.test(patch.origin_airport)) throw new Error('Airport codes are three letters, like DFW.')
    }
    if (patch.depart_on && patch.return_on && patch.return_on < patch.depart_on) throw new Error('The return date is before the departure date.')
    const { data, error } = await createClient().from('trip_requests').update(patch).eq('id', id).select('id')
    if (error) throw problem(error, 'The trip could not be saved.')
    if (!data?.length) throw new Error('This trip can no longer be edited. Withdraw it first, or reload.')
}

export async function deleteDraftTrip(id: string) {
    const { data, error } = await createClient().from('trip_requests').delete().eq('id', id).select('id')
    if (error) throw problem(error, 'The draft could not be deleted.')
    if (!data?.length) throw new Error('Only a draft that was never submitted can be deleted. Cancel the trip instead.')
}

export type ItemInput = Pick<TripItem, 'kind' | 'label'> & Partial<Pick<TripItem, 'details' | 'quantity' | 'unit_minor' | 'occupants' | 'amount_minor' | 'ticket_type_id' | 'hotel_id' | 'uses_included_pass' | 'url' | 'sort_order'>>
const ITEM_ORDER: Record<TripItemKind, number> = { ticket: 10, flight: 20, hotel: 30, ground: 40, meals: 50, other: 60 }

export async function saveItem(tripId: string, itemId: string | null, input: ItemInput) {
    if (input.url && !/^https?:\/\//i.test(input.url)) throw new Error('Links must start with http:// or https://')
    const row = { ...input, sort_order: input.sort_order ?? ITEM_ORDER[input.kind], label: input.label.trim() }
    if (!row.label) throw new Error('Give this cost a name.')
    const db = createClient()
    const { data, error } = itemId
        ? await db.from('trip_request_items').update(row).eq('id', itemId).select('id')
        : await db.from('trip_request_items').insert({ ...row, trip_request_id: tripId }).select('id')
    if (error) throw problem(error, 'The cost could not be saved.')
    if (!data?.length) throw new Error('This trip can no longer be edited. Withdraw it first, or reload.')
}

export async function deleteItem(itemId: string) {
    const { data, error } = await createClient().from('trip_request_items').delete().eq('id', itemId).select('id')
    if (error) throw problem(error, 'The cost could not be removed.')
    if (!data?.length) throw new Error('This trip can no longer be edited. Withdraw it first, or reload.')
}

// -------------------------------------------------------------- workflow ---

async function rpc<T>(fn: string, args: Record<string, unknown>, fallback: string): Promise<T> {
    const { data, error } = await createClient().rpc(fn, args)
    if (error) throw problem(error, fallback)
    return data as T
}
export const submitTrip = (id: string, overPolicyReason: string | null) =>
    rpc<{ status: string; version: number; total_minor: number; over_policy: boolean }>('submit_trip_request', { p_trip: id, p_over_policy_reason: overPolicyReason }, 'The trip could not be submitted.')
export const decideTrip = (id: string, version: number, decision: 'approved' | 'rejected' | 'returned', note: string | null) =>
    rpc<void>('decide_trip_request', { p_trip: id, p_version: version, p_decision: decision, p_note: note }, 'The decision could not be saved.')
export const withdrawTrip = (id: string) => rpc<void>('withdraw_trip_request', { p_trip: id }, 'The trip could not be withdrawn.')
export const cancelTrip = (id: string, note: string | null) => rpc<void>('cancel_trip_request', { p_trip: id, p_note: note }, 'The trip could not be cancelled.')
export const recordBooking = (itemId: string, status: BookingStatus, actualMinor: number | null, confirmation: string | null, note: string | null) =>
    rpc<TripStatus>('record_trip_booking', { p_item: itemId, p_status: status, p_actual_minor: actualMinor, p_confirmation: confirmation, p_note: note }, 'The booking could not be saved.')

// --------------------------------------------------- library: hotels ---

export interface EditionHotel {
    id: string
    edition_id: string
    name: string
    address: string | null
    distance_note: string | null
    nightly_rate: number | null
    currency: string | null
    booking_url: string | null
    booking_deadline: string | null
    notes: string | null
    sort_order: number
}
export type HotelInput = Omit<EditionHotel, 'id' | 'edition_id' | 'sort_order'>

export async function fetchEditionHotels(editionId: string): Promise<EditionHotel[]> {
    const { data, error } = await createClient().from('edition_hotels').select('*').eq('edition_id', editionId).order('sort_order').order('name')
    if (error) throw new Error('Hotels could not be loaded.')
    return (data ?? []).map((h) => ({ ...h, nightly_rate: h.nightly_rate === null ? null : Number(h.nightly_rate) }))
}

export async function saveEditionHotel(editionId: string, hotelId: string | null, input: HotelInput) {
    if (!input.name.trim()) throw new Error('Enter the hotel name.')
    if (input.booking_url && !/^https?:\/\//i.test(input.booking_url)) throw new Error('The booking link must start with http:// or https://')
    if (input.nightly_rate !== null && !input.currency) input.currency = 'USD'
    const db = createClient()
    const { data, error } = hotelId
        ? await db.from('edition_hotels').update(input).eq('id', hotelId).select('id')
        : await db.from('edition_hotels').insert({ ...input, edition_id: editionId }).select('id')
    if (error) throw new Error(error.code === '23505' ? 'This hotel is already listed for this event.' : 'The hotel could not be saved.')
    if (!data?.length) throw new Error('The hotel could not be saved.')
}

export async function deleteEditionHotel(hotelId: string) {
    const { data, error } = await createClient().from('edition_hotels').delete().eq('id', hotelId).select('id')
    if (error) throw new Error('The hotel could not be removed.')
    if (!data?.length) throw new Error('Only administrators can remove hotels.')
}
