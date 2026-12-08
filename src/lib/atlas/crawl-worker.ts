import 'server-only'
import { createHash } from 'node:crypto'
import OpenAI from 'openai'
import { createClient as createSupabaseClient, type SupabaseClient } from '@supabase/supabase-js'
import { eventraDatabaseUrl } from '@/lib/supabase/project'
import { fetchPublicText } from '@/lib/security/public-fetch'
import { pageText } from '@/lib/events/search-research'
import { EXTRACTION_JSON_SCHEMA, buildExtractionPrompt, parseRawExtraction, verifyExtraction } from './extraction'
import { calculateCost } from '@/lib/ai/openai-service'
import { nextCrawlAt, planMerge, type CurrentState } from './merge'
import { pickSitePages } from './site-pages'

/** Stop picking up new editions after this long, leaving room to finish the current one. */
const BUDGET_MS = 200_000
const PAGE_CHARS = 20_000

interface Claimed { edition_id: string; edition_name: string; year: number; start_date: string | null; end_date: string | null; date_precision: string; url: string; crawl_pages: Record<string, string> }
export interface CrawlOutcome { edition: string; pages: number; changedPages: number; filled: number; changes: number; added: number; error?: string; pageHashes?: Record<string, string> }

function admin() {
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!key) throw new Error('Atlas crawler is not configured')
    return createSupabaseClient(eventraDatabaseUrl(), key, { auth: { persistSession: false, autoRefreshToken: false } })
}
let ai: OpenAI | null = null
function openai() {
    if (!process.env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY is not configured')
    return (ai ??= new OpenAI({ apiKey: process.env.OPENAI_API_KEY.trim(), timeout: 60_000, maxRetries: 1 }))
}
const sha = (text: string) => createHash('sha256').update(text).digest('hex')

async function fetchPage(url: string) {
    // Some event home pages exceed 512KB of markup; the readable text is near the top.
    const page = await fetchPublicText(url, Date.now() + 10_000, 0, { truncateAt: 2 * 1024 * 1024 })
    if (page.status >= 400) throw new Error(`HTTP ${page.status}`)
    return page
}

/** Records the page as a shared evidence source and returns its id and content hash. */
async function recordSource(db: SupabaseClient, url: string, text: string) {
    const hash = sha(text)
    const { data: existing } = await db.from('sources').select('id,content_hash').eq('url', url).eq('source_type', 'official_site').order('created_at', { ascending: false }).limit(1).maybeSingle()
    if (existing && existing.content_hash === hash) {
        await db.from('sources').update({ fetched_at: new Date().toISOString() }).eq('id', existing.id)
        return { id: existing.id as string, hash }
    }
    // New content gets its own source row, so older evidence keeps pointing at what it was read from.
    const { data, error } = await db.from('sources').insert({ source_type: 'official_site', url, title: new URL(url).hostname + new URL(url).pathname, visibility: 'public', content_hash: hash, fetched_at: new Date().toISOString() }).select('id').single()
    if (error || !data) throw new Error('Could not record the source page')
    return { id: data.id as string, hash }
}

async function currentState(db: SupabaseClient, editionId: string): Promise<CurrentState> {
    const [edition, audience, logistics, packages, deadlines, tickets, contacts, changes, hotels] = await Promise.all([
        db.from('event_editions').select('start_date,end_date,date_precision,status,city,country,venue,venue_address,expo_hours,series_id').eq('id', editionId).single(),
        db.from('edition_audience').select('*').eq('edition_id', editionId).maybeSingle(),
        db.from('edition_logistics').select('*').eq('edition_id', editionId).maybeSingle(),
        db.from('sponsor_packages').select('name').eq('edition_id', editionId),
        db.from('edition_deadlines').select('deadline_type,due_date').eq('edition_id', editionId),
        db.from('ticket_types').select('name').eq('edition_id', editionId),
        db.from('organizer_contacts').select('name,email').eq('edition_id', editionId),
        db.from('edition_changes').select('field_key,new_value').eq('edition_id', editionId).in('status', ['pending', 'dismissed']),
        db.from('edition_hotels').select('name').eq('edition_id', editionId),
    ])
    if (edition.error || !edition.data) throw new Error('Edition not found')
    const seriesContacts = await db.from('organizer_contacts').select('name,email').eq('series_id', edition.data.series_id)
    return {
        edition: edition.data,
        audience: audience.data, logistics: logistics.data,
        packages: packages.data ?? [], deadlines: deadlines.data ?? [], tickets: tickets.data ?? [],
        contacts: [...(contacts.data ?? []), ...(seriesContacts.data ?? [])],
        knownChanges: changes.data ?? [],
        hotels: hotels.data ?? [],
    }
}

/** `usageUserId`: the member who asked for this read; the AI cost is recorded against them. */
export async function crawlEdition(db: SupabaseClient, e: Claimed, usageUserId?: string): Promise<CrawlOutcome> {
    const outcome: CrawlOutcome = { edition: e.edition_name, pages: 0, changedPages: 0, filled: 0, changes: 0, added: 0 }
    const home = await fetchPage(e.url)
    const pages = [{ url: home.url, text: pageText(home.text) }]
    const extra = await Promise.allSettled(pickSitePages(home.text, home.url).map(async (p) => {
        const page = await fetchPage(p.url)
        return { url: page.url, text: pageText(page.text) }
    }))
    for (const r of extra) if (r.status === 'fulfilled' && !pages.some((p) => p.url === r.value.url)) pages.push(r.value)
    const readable = pages.filter((p) => p.text.replace(/Structured page data:/, '').trim().length > 200)
    outcome.pages = readable.length

    const changed: { url: string; text: string; sourceId: string }[] = []
    const seen: Record<string, string> = {}
    for (const p of readable) {
        const source = await recordSource(db, p.url, p.text)
        seen[p.url] = source.hash
        if (e.crawl_pages?.[p.url] !== source.hash) changed.push({ ...p, sourceId: source.id })
    }
    outcome.changedPages = changed.length
    outcome.pageHashes = seen
    if (!changed.length) return outcome

    const text = changed.map((p, i) => `[[page ${i + 1}]]\n${p.url}\n${p.text.slice(0, PAGE_CHARS)}`).join('\n\n')
    const response = await openai().chat.completions.create({
        model: 'gpt-4o-mini', temperature: 0, max_tokens: 6000,
        response_format: { type: 'json_schema', json_schema: { name: 'event_site_facts', strict: true, schema: EXTRACTION_JSON_SCHEMA } },
        messages: buildExtractionPrompt({ editionName: e.edition_name, year: e.year, startDate: e.start_date, docType: 'official website', text, source: 'website' }),
    })
    if (response.usage) {
        // Scheduled crawls have no member: their usage is recorded without one.
        const { error } = await db.from('ai_usage').insert({
            user_id: usageUserId ?? null, feature: usageUserId ? 'event_site_refresh' : 'event_site_crawl', model: 'gpt-4o-mini',
            prompt_tokens: response.usage.prompt_tokens, completion_tokens: response.usage.completion_tokens, total_tokens: response.usage.total_tokens,
            estimated_cost: calculateCost('gpt-4o-mini', response.usage.prompt_tokens, response.usage.completion_tokens),
            request_data: { edition_id: e.edition_id }, status: 'success',
        })
        if (error) console.error('Failed to record AI usage for a site refresh:', error.message)
    }
    let raw: unknown = null
    try { raw = JSON.parse(response.choices[0]?.message?.content ?? '') } catch { /* handled below */ }
    if (!raw || typeof raw !== 'object') throw new Error('The AI returned an unusable answer')
    const { raw: proposals, invalid } = parseRawExtraction(raw)
    const extraction = verifyExtraction(proposals, text, false, invalid, e.year, { start: e.date_precision === 'exact' ? e.start_date : null, end: e.date_precision === 'exact' ? e.end_date : null, name: e.edition_name })
    const plan = planMerge(await currentState(db, e.edition_id), extraction)
    const sourceFor = (page: number | null) => (page && changed[page - 1] ? changed[page - 1].sourceId : changed[0].sourceId)

    if (Object.keys(plan.editionPatch).length) {
        const { error } = await db.from('event_editions').update(plan.editionPatch).eq('id', e.edition_id)
        if (error) throw new Error('Could not save edition facts')
    }
    for (const [table, patch] of [['edition_audience', plan.audiencePatch], ['edition_logistics', plan.logisticsPatch]] as const) {
        if (!Object.keys(patch).length) continue
        const { error } = await db.from(table).upsert({ edition_id: e.edition_id, ...patch }, { onConflict: 'edition_id' })
        if (error) throw new Error(`Could not save ${table}`)
    }
    const writtenFields = plan.facts.filter((f) => f.current).map((f) => f.field_key)
    if (writtenFields.length) await db.from('edition_facts').update({ is_current: false }).eq('edition_id', e.edition_id).in('field_key', writtenFields).eq('is_current', true)
    if (plan.facts.length) {
        await db.from('edition_facts').insert(plan.facts.map((f) => ({
            edition_id: e.edition_id, field_key: f.field_key, value: f.value, source_id: sourceFor(f.page), quote: f.quote, page: null, is_current: f.current,
        })))
    }
    if (plan.changes.length) {
        await db.from('edition_changes').insert(plan.changes.map((c) => ({
            edition_id: e.edition_id, field_key: c.field_key, old_value: c.old_value, new_value: c.new_value, source_id: sourceFor(c.page), severity: c.severity,
        })))
    }
    // Items keep the page they were read from and the words that state them.
    const strip = <T extends { quote: string; page: number | null }>(item: T) => { const { quote, page, ...rest } = item; return { ...rest, quote, source_id: sourceFor(page) } }
    const inserts = [
        ['sponsor_packages', plan.packages.map((p) => ({ ...strip(p), edition_id: e.edition_id }))],
        ['edition_deadlines', plan.deadlines.map((d) => ({ ...strip(d), edition_id: e.edition_id }))],
        ['ticket_types', plan.tickets.map((t) => ({ ...strip(t), edition_id: e.edition_id }))],
        ['organizer_contacts', plan.contacts.map((c) => ({ ...strip(c), edition_id: e.edition_id }))],
        ['edition_hotels', plan.hotels.map((h) => ({ ...strip(h), edition_id: e.edition_id, created_by: null }))],
    ] as const
    for (const [table, rows] of inserts) {
        if (!rows.length) continue
        const { error } = await db.from(table).insert(rows as Record<string, unknown>[])
        if (error) throw new Error(`Could not save ${table}`)
        outcome.added += rows.length
    }
    outcome.filled = writtenFields.length
    outcome.changes = plan.changes.length
    return outcome
}

/** Visits official sites of editions that are due, until the time budget runs out. */
export async function runAtlasCrawl(options: { limit?: number } = {}) {
    const db = admin()
    const started = Date.now()
    const results: CrawlOutcome[] = []
    while (Date.now() - started < BUDGET_MS && results.length < (options.limit ?? 12)) {
        const { data, error } = await db.rpc('claim_atlas_crawl', { p_limit: 1 })
        if (error) throw new Error('Could not claim editions to crawl')
        const e = (data as Claimed[] | null)?.[0]
        if (!e) break
        const now = new Date()
        try {
            const outcome = await crawlEdition(db, e)
            results.push(outcome)
            // Schedule from the dates as they are now; the crawl may just have filled them in.
            const { data: dates } = await db.from('event_editions').select('start_date,end_date,date_precision').eq('id', e.edition_id).single()
            await db.from('event_editions').update({
                last_crawled_at: now.toISOString(), crawl_error: null, crawl_lease_until: null,
                crawl_pages: { ...(e.crawl_pages ?? {}), ...(outcome.pageHashes ?? {}) },
                next_crawl_at: nextCrawlAt(dates ?? e, now)?.toISOString() ?? null,
            }).eq('id', e.edition_id)
        } catch (error) {
            const message = error instanceof Error ? error.message.slice(0, 300) : 'Crawl failed'
            results.push({ edition: e.edition_name, pages: 0, changedPages: 0, filled: 0, changes: 0, added: 0, error: message })
            // Try again in three days; the error is shown on the edition page.
            await db.from('event_editions').update({ crawl_error: message, crawl_lease_until: null, next_crawl_at: new Date(now.getTime() + 3 * 86_400_000).toISOString() }).eq('id', e.edition_id)
        }
    }
    return results
}

/**
 * Re-reads one edition now. Uses the same claim as the scheduler, so a refresh and an hourly run
 * never process the same edition at once, and past editions are refused for the same reason.
 */
export async function refreshEditionFromSite(editionId: string, userId: string): Promise<CrawlOutcome | { refused: string }> {
    const db = admin()
    const { data: info } = await db.from('event_editions').select('id,status,start_date,end_date,date_precision,edition_url,series:event_series(website_url)').eq('id', editionId).single()
    if (!info) return { refused: 'Event not found' }
    const series = Array.isArray(info.series) ? info.series[0] : info.series
    if (!/^https?:\/\//i.test(info.edition_url ?? series?.website_url ?? '')) return { refused: 'Add the official website first, then refresh.' }
    const today = new Date().toISOString().slice(0, 10)
    if (info.status === 'completed' || (info.date_precision === 'exact' && (info.end_date ?? info.start_date ?? today) < today)) {
        return { refused: 'Past editions are not refreshed from the website: it now describes a newer edition.' }
    }
    if (info.status === 'cancelled') return { refused: 'This edition is cancelled.' }
    const { data } = await db.rpc('claim_atlas_crawl_one', { p_edition: editionId })
    const e = (data as Claimed[] | null)?.[0]
    if (!e) return { refused: 'This event is being read right now. Try again in a few minutes.' }
    const now = new Date()
    try {
        const outcome = await crawlEdition(db, e, userId)
        const { data: dates } = await db.from('event_editions').select('start_date,end_date,date_precision').eq('id', editionId).single()
        await db.from('event_editions').update({
            last_crawled_at: now.toISOString(), crawl_error: null, crawl_lease_until: null,
            crawl_pages: { ...(e.crawl_pages ?? {}), ...(outcome.pageHashes ?? {}) },
            next_crawl_at: nextCrawlAt(dates ?? e, now)?.toISOString() ?? null,
        }).eq('id', editionId)
        const { pageHashes: _hashes, ...visible } = outcome
        return visible
    } catch (error) {
        const message = error instanceof Error ? error.message.slice(0, 300) : 'Crawl failed'
        await db.from('event_editions').update({ crawl_error: message, crawl_lease_until: null, next_crawl_at: new Date(now.getTime() + 3 * 86_400_000).toISOString() }).eq('id', editionId)
        throw error
    }
}
