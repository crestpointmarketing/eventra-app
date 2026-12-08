import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { eventInsert } from '../src/lib/events/write'

const owner = '10000000-0000-4000-8000-000000000001'
const colleague = '10000000-0000-4000-8000-000000000002'
const outsider = '10000000-0000-4000-8000-000000000003'
const event = '20000000-0000-4000-8000-000000000001'
const lead = '30000000-0000-4000-8000-000000000001'
const task = '40000000-0000-4000-8000-000000000001'

async function database() {
    const db = new PGlite()
    await db.exec(`
        CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
        CREATE SCHEMA auth; CREATE SCHEMA storage; CREATE SCHEMA extensions;
        CREATE FUNCTION extensions.uuid_generate_v4() RETURNS uuid LANGUAGE sql AS 'SELECT gen_random_uuid()';
        CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,raw_user_meta_data jsonb DEFAULT '{}');
        CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
        CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$SELECT current_user::text$$;
        CREATE FUNCTION auth.email() RETURNS text LANGUAGE sql STABLE AS $$SELECT current_setting('request.jwt.claim.email',true)$$;
        CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
        CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id text,name text);
        ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
        CREATE FUNCTION storage.foldername(text) RETURNS text[] LANGUAGE sql AS $$SELECT string_to_array($1,'/')$$;
        GRANT USAGE ON SCHEMA public,auth,storage TO anon,authenticated;
        GRANT SELECT,INSERT,UPDATE,DELETE ON storage.objects TO anon,authenticated;
    `)
    await db.exec(readFileSync('supabase/migrations/20260813010000_eventra_production_baseline.sql','utf8'))
    await db.exec(`
        INSERT INTO auth.users(id,email) VALUES('${owner}','owner@example.test'),('${colleague}','colleague@example.test'),('${outsider}','outsider@example.test');
        INSERT INTO public.events(id,name,event_type,owner_id) VALUES('${event}','Test event','Summit','${owner}');
        INSERT INTO public.leads(id,event_id,first_name,last_name,email,company,owner_id) VALUES('${lead}','${event}','Test','Lead','lead@example.test','Test','${colleague}');
        INSERT INTO public.tasks(id,event_id,title,assigned_to,status) VALUES('${task}','${event}','Task','${colleague}','done');
        INSERT INTO public.task_checklist_items(task_id,title) VALUES('${task}','Checklist');
    `)
    for (const file of readdirSync('supabase/migrations').filter(f=>f.endsWith('.sql') && f > '20260813010000_eventra_production_baseline.sql').sort()) await db.exec(readFileSync(`supabase/migrations/${file}`,'utf8'))
    await db.exec("SET row_security=on")
    return db
}
async function asUser(db: PGlite, id: string) {
    await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub','${id}',false); SET ROLE authenticated;`)
}

test('new and duplicated events belong to the caller and can be deleted by that caller', async () => {
    const db = await database()
    try {
        await asUser(db, colleague)
        await assert.rejects(db.query(
            'INSERT INTO public.events(name,event_type,owner_id) VALUES($1,$2,$3)',
            ['Old form default', 'Summit', owner],
        ), /Owner must be current user/)
        const source = (await db.query<Record<string, unknown>>('SELECT * FROM public.events WHERE id=$1', [event])).rows[0]
        const input = eventInsert({ ...source, name: 'Copy', owner: { id: owner }, leads: [], share_token: 'old-token' }, colleague)
        const columns = Object.keys(input)
        const copied = (await db.query<{ id: string; owner_id: string; share_token: string | null }>(
            `INSERT INTO public.events (${columns.join(',')}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(',')}) RETURNING id,owner_id,share_token`,
            Object.values(input),
        )).rows[0]
        assert.equal(copied.owner_id, colleague)
        assert.equal(copied.share_token, null)
        assert.notEqual(copied.id, event)
        assert.equal((await db.query<{ n: number }>('SELECT public.delete_events_atomic($1::uuid[]) AS n', [[copied.id]])).rows[0].n, 1)
        assert.equal((await db.query('SELECT id FROM public.events WHERE id=$1', [event])).rows.length, 1)
    } finally { await db.close() }
})

test('search jobs isolate users, lease atomically, cancel safely and import transactionally', async () => {
    const db = await database()
    try {
        await asUser(db, outsider)
        await assert.rejects(db.query('SELECT public.create_event_search($1,$2)', [{ mode: 'discover' }, 'test']), /Membership required/)
        await asUser(db, owner)
        const job = (await db.query<{ id: string }>('SELECT public.create_event_search($1,$2) AS id', [{ mode: 'discover' }, 'test'])).rows[0].id
        await assert.rejects(db.query('SELECT public.create_event_search($1,$2)', [{ mode: 'discover' }, 'test']), /already running/)
        await assert.rejects(db.query('SELECT * FROM public.claim_event_search($1,$2)', ['test', job]), /permission denied/)
        await asUser(db, colleague)
        assert.equal((await db.query('SELECT * FROM public.event_search_jobs')).rows.length, 0)
        assert.equal((await db.query<{ cancelled: boolean }>('SELECT public.cancel_event_search($1) AS cancelled', [job])).rows[0].cancelled, false)
        await db.exec('RESET ROLE')
        const claimed = await db.query('SELECT * FROM public.claim_event_search($1,$2)', ['test', job])
        assert.equal(claimed.rows.length, 1)
        assert.equal((await db.query('SELECT * FROM public.claim_event_search($1,$2)', ['test', job])).rows.length, 0)
        const result = { id: 'result-1', name: 'Verified Test', category: 'strict', editionKey: 'series|organizer|2027', website_url: 'https://example.test', resolved: Object.fromEntries(Object.entries({ name: 'Verified Test', event_type: 'Summit', start_date: '2027-01-10', end_date: '2027-01-11', city: 'Toronto', country: 'Canada' }).map(([k, v]) => [k, { value: v, status: 'verified' }])) }
        await db.query("UPDATE public.event_search_jobs SET status='completed',results=$1 WHERE id=$2", [[result], job])
        await asUser(db, colleague)
        await assert.rejects(db.query('SELECT public.import_event_search($1,$2,false,$3)', [job, 'result-1', []]), /unavailable/)
        await asUser(db, owner)
        await assert.rejects(db.query('SELECT public.import_event_search($1,$2,false,$3)', [job, 'result-1', [{ title: 'Invalid', priority: 'invalid' }]]), /tasks_priority_check/)
        assert.equal((await db.query("SELECT * FROM public.events WHERE name='Verified Test'")).rows.length, 0)
        const imported = (await db.query<{ value: { eventId: string; skipped: boolean } }>('SELECT public.import_event_search($1,$2,false,$3) AS value', [job, 'result-1', []])).rows[0].value
        assert.equal(imported.skipped, false)
        assert.equal((await db.query('SELECT * FROM public.tasks WHERE event_id=$1', [imported.eventId])).rows.length, 0)
        assert.equal((await db.query<{ value: { skipped: boolean } }>('SELECT public.import_event_search($1,$2,false,$3) AS value', [job, 'result-1', []])).rows[0].value.skipped, true)
        const queued = (await db.query<{ id: string }>("INSERT INTO public.event_discovery_queue(type,status,event_data) VALUES('NEW','PENDING','{}') RETURNING id")).rows[0].id
        const payload = { name: 'Queue test', event_type: 'Summit' }
        const first = (await db.query<{ id: string }>('SELECT public.approve_discovery_item($1,$2,$3) AS id', [queued, payload, []])).rows[0].id
        const second = (await db.query<{ id: string }>('SELECT public.approve_discovery_item($1,$2,$3) AS id', [queued, payload, []])).rows[0].id
        assert.equal(first, second)
    } finally { await db.close() }
})

test('migrations enforce team membership, ownership, atomic deletion and shared projection', async () => {
    const db = await database()
    try {
        await db.exec('SET ROLE anon')
        await assert.rejects(db.query<any>('SELECT * FROM public.leads'), /permission denied/)
        await asUser(db, outsider)
        assert.equal((await db.query<any>('SELECT * FROM public.events')).rows.length,0)
        await assert.rejects(db.exec(`INSERT INTO public.events(name,event_type,owner_id) VALUES('Denied','Summit','${outsider}')`),/row-level security/)
        await asUser(db, colleague)
        assert.equal((await db.query<any>('SELECT * FROM public.events')).rows.length,1)
        const activity=(await db.query<any>("INSERT INTO public.lead_activities(lead_id,activity_type) VALUES($1,'email_recommended') RETURNING created_by",[lead])).rows[0]
        assert.equal(activity.created_by,colleague)
        await assert.rejects(db.query("INSERT INTO public.lead_activities(lead_id,activity_type,created_by) VALUES($1,'email_sent',$2)",[lead,owner]),/row-level security/)
        await assert.rejects(db.exec(`UPDATE public.events SET owner_id='${colleague}' WHERE id='${event}'`),/Owner permission/)
        await assert.rejects(db.query<any>('SELECT public.delete_events_atomic($1::uuid[])',[[event]]),/Only owners/)
        await asUser(db, owner)
        const token='a'.repeat(64)
        await db.exec(`UPDATE public.events SET share_token='${token}',share_expires_at=now()+interval '1 day' WHERE id='${event}'`)
        await db.exec("RESET ROLE; SELECT set_config('request.jwt.claim.sub','',false); SET ROLE anon;")
        const shared = (await db.query<{value: Record<string,unknown>}>('SELECT public.get_shared_event($1) AS value',[token])).rows[0].value
        assert.equal(shared.name,'Test event'); assert.equal(shared.owner_id,undefined); assert.equal(shared.share_token,undefined)
        await asUser(db, owner)
        await db.exec(`UPDATE public.events SET share_expires_at=now()-interval '1 day' WHERE id='${event}'`)
        assert.equal((await db.query<any>('SELECT public.get_shared_event($1) AS value',[token])).rows[0].value,null)
        await db.exec(`RESET ROLE; CREATE FUNCTION public.fail_delete_test() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'Injected failure'; END$$;
            CREATE TRIGGER fail_delete_test BEFORE DELETE ON public.events FOR EACH ROW EXECUTE FUNCTION public.fail_delete_test();`)
        await asUser(db,owner)
        await assert.rejects(db.query<any>('SELECT public.delete_events_atomic($1::uuid[])',[[event]]),/Injected failure/)
        assert.equal((await db.query<any>('SELECT event_id FROM public.leads')).rows[0].event_id,event)
        assert.equal((await db.query<any>('SELECT * FROM public.task_checklist_items')).rows.length,1)
        await db.exec('RESET ROLE; DROP TRIGGER fail_delete_test ON public.events;')
        await asUser(db,owner)
        assert.equal((await db.query<any>('SELECT public.delete_events_atomic($1::uuid[]) AS n',[[event]])).rows[0].n,1)
        assert.equal((await db.query<any>('SELECT event_id FROM public.leads')).rows[0].event_id,null)
        assert.equal((await db.query<any>('SELECT * FROM public.tasks')).rows.length,0)
    } finally { await db.close() }
})

test('AI quota is atomic across concurrent callers and inaccessible to outsiders', async () => {
    const db = await database()
    try {
        await asUser(db,outsider)
        await assert.rejects(db.query<any>('SELECT public.consume_ai_request()'),/Membership required/)
        await asUser(db,owner)
        const responses=await Promise.all(Array.from({length:25},()=>db.query<{allowed:boolean}>('SELECT public.consume_ai_request() AS allowed')))
        assert.equal(responses.filter(r=>r.rows[0].allowed).length,20)
        await assert.rejects(db.exec('DELETE FROM public.ai_request_limits'),/permission denied/)
    } finally { await db.close() }
})

test('template edits roll back on child failure and reject stale versions', async () => {
    const db=await database()
    try {
        await asUser(db,owner)
        const payload={name:'Original',category:'follow_up',goal:'book_meeting',subjects:[{subject:'Hello',sort_order:1}],
            blocks:[{block_type:'opening',content:'Hello {{first_name}}',sort_order:1,allowed_vars:['first_name']}],
            cta:{cta_type:'reply',cta_text:'Reply'}}
        const row=(await db.query<any>('SELECT * FROM public.save_email_template($1::jsonb)',[JSON.stringify(payload)])).rows[0]
        const bad={...payload,id:row.id,expected_version:row.version,name:'Should roll back',blocks:[{block_type:'invalid',content:'x'}]}
        await assert.rejects(db.query('SELECT * FROM public.save_email_template($1::jsonb)',[JSON.stringify(bad)]),/invalid input value/)
        assert.equal((await db.query<any>('SELECT name FROM public.email_templates WHERE id=$1',[row.id])).rows[0].name,'Original')
        assert.equal((await db.query<any>('SELECT subject FROM public.email_template_subjects WHERE template_id=$1',[row.id])).rows[0].subject,'Hello')
        await assert.rejects(db.query('SELECT * FROM public.save_email_template($1::jsonb)',[JSON.stringify({...payload,id:row.id,expected_version:0})]),/Template changed/)
        const updated=(await db.query<any>('SELECT * FROM public.save_email_template($1::jsonb)',[JSON.stringify({...payload,id:row.id,expected_version:row.version,name:'Updated'})])).rows[0]
        assert.equal(updated.version,row.version+1)
        await asUser(db,colleague)
        assert.equal((await db.query('SELECT * FROM public.email_templates')).rows.length,1)
        await assert.rejects(db.query('SELECT * FROM public.save_email_template($1::jsonb)',[JSON.stringify({...payload,id:row.id,expected_version:updated.version})]),/Owner required/)
    } finally { await db.close() }
})

test('template soft deletion hides rows, is idempotent and rejects other members and system templates', async () => {
    const db = await database()
    try {
        await asUser(db, owner)
        const payload = { name: 'Delete test', category: 'follow_up', goal: 'book_meeting' }
        const template = (await db.query<{ id: string }>('SELECT * FROM public.save_email_template($1::jsonb)', [JSON.stringify(payload)])).rows[0]
        await asUser(db, colleague)
        await assert.rejects(db.query('SELECT public.soft_delete_email_template($1)', [template.id]), /Only the template owner/)
        await asUser(db, outsider)
        await assert.rejects(db.query('SELECT public.soft_delete_email_template($1)', [template.id]), /Membership required/)
        await asUser(db, owner)
        for (let i = 0; i < 2; i++) {
            assert.equal((await db.query<{ ok: boolean }>('SELECT public.soft_delete_email_template($1) AS ok', [template.id])).rows[0].ok, true)
        }
        assert.equal((await db.query('SELECT * FROM public.email_templates WHERE id=$1', [template.id])).rows.length, 0)
        await db.exec('RESET ROLE')
        const deleted = (await db.query<{ deleted_at: string; version: number }>('SELECT deleted_at,version FROM public.email_templates WHERE id=$1', [template.id])).rows[0]
        assert.ok(deleted.deleted_at)
        assert.equal(deleted.version, 2)
        await db.query('UPDATE public.email_templates SET is_system=true,deleted_at=NULL WHERE id=$1', [template.id])
        await asUser(db, owner)
        await assert.rejects(db.query('SELECT public.soft_delete_email_template($1)', [template.id]), /Only the template owner/)
    } finally { await db.close() }
})

test('saved search results are private to the member who saved them', async () => {
    const db = await database()
    try {
        await asUser(db, owner)
        const job = (await db.query<{ id: string }>('SELECT public.create_event_search($1,$2) AS id', [{ mode: 'discover' }, 'test'])).rows[0].id
        await db.query('INSERT INTO public.saved_search_results(job_id,result_id,result) VALUES($1,$2,$3)', [job, 'r1', { id: 'r1', name: 'Saved event' }])
        await assert.rejects(db.query('INSERT INTO public.saved_search_results(job_id,result_id,result) VALUES($1,$2,$3)', [job, 'r1', { id: 'r1' }]), /duplicate key/)
        await assert.rejects(db.query('INSERT INTO public.saved_search_results(job_id,result_id,result,user_id) VALUES($1,$2,$3,$4)', [job, 'r2', { id: 'r2' }, colleague]), /row-level security/)
        await asUser(db, colleague)
        assert.equal((await db.query('SELECT * FROM public.saved_search_results')).rows.length, 0)
        await assert.rejects(db.query('INSERT INTO public.saved_search_results(job_id,result_id,result) VALUES($1,$2,$3)', [job, 'r3', { id: 'r3' }]), /row-level security/)
        await db.query('DELETE FROM public.saved_search_results')
        await asUser(db, outsider)
        assert.equal((await db.query('SELECT * FROM public.saved_search_results')).rows.length, 0)
        await asUser(db, owner)
        assert.equal((await db.query('SELECT * FROM public.saved_search_results')).rows.length, 1)
        await db.query('DELETE FROM public.saved_search_results WHERE result_id=$1', ['r1'])
        assert.equal((await db.query('SELECT * FROM public.saved_search_results')).rows.length, 0)
    } finally { await db.close() }
})

test('administrators can change and delete any record; members cannot grant themselves the role', async () => {
    const db = await database()
    try {
        await asUser(db, colleague)
        await assert.rejects(db.query("UPDATE public.eventra_members SET role='admin' WHERE user_id=$1", [colleague]), /permission denied/)
        await assert.rejects(db.query<any>('SELECT public.delete_events_atomic($1::uuid[])', [[event]]), /Only owners/)
        await asUser(db, owner)
        await db.exec(`RESET ROLE; INSERT INTO public.event_comments(event_id,author_email,body) VALUES('${event}','owner@example.test','Owner note')`)
        await asUser(db, owner)
        const template = (await db.query<{ id: string; version: number }>('SELECT * FROM public.save_email_template($1::jsonb)', [JSON.stringify({ name: 'Owner template', category: 'follow_up', goal: 'book_meeting' })])).rows[0]
        assert.equal((await db.query('DELETE FROM public.leads WHERE id=$1 RETURNING id', [lead])).rows.length, 0)
        await db.exec(`RESET ROLE; UPDATE public.eventra_members SET role='admin' WHERE user_id='${colleague}'`)
        await asUser(db, colleague)
        assert.equal((await db.query<{ admin: boolean }>('SELECT public.is_eventra_admin() AS admin')).rows[0].admin, true)
        const edited = (await db.query<{ name: string }>('SELECT * FROM public.save_email_template($1::jsonb)', [JSON.stringify({ id: template.id, expected_version: template.version, name: 'Edited by admin' })])).rows[0]
        assert.equal(edited.name, 'Edited by admin')
        assert.equal((await db.query<{ ok: boolean }>('SELECT public.soft_delete_email_template($1) AS ok', [template.id])).rows[0].ok, true)
        assert.equal((await db.query('DELETE FROM public.event_comments RETURNING id')).rows.length, 1)
        await db.query("UPDATE public.events SET owner_id=$1 WHERE id=$2", [colleague, event])
        await db.query("UPDATE public.events SET owner_id=$1 WHERE id=$2", [owner, event])
        assert.equal((await db.query<{ n: number }>('SELECT public.delete_events_atomic($1::uuid[]) AS n', [[event]])).rows[0].n, 1)
        assert.equal((await db.query('SELECT * FROM public.tasks')).rows.length, 0)
        await asUser(db, outsider)
        assert.equal((await db.query<{ admin: boolean }>('SELECT public.is_eventra_admin() AS admin')).rows[0].admin, false)
    } finally { await db.close() }
})

test('the legacy follow_up_records table is closed to the public and to members', async () => {
    const db = await database()
    try {
        await db.exec('SET ROLE anon')
        await assert.rejects(db.query('SELECT * FROM public.follow_up_records'), /permission denied/)
        await assert.rejects(db.query('DELETE FROM public.follow_up_records'), /permission denied/)
        await asUser(db, owner)
        await assert.rejects(db.query('SELECT * FROM public.follow_up_records'), /permission denied/)
    } finally { await db.close() }
})

test('the event atlas is team-only, keeps participation history and reports missing required fields', async () => {
    const db = await database()
    try {
        await asUser(db, owner)
        const series = (await db.query<{ id: string }>("INSERT INTO public.event_series(series_key,name) VALUES('ai4','Ai4') RETURNING id")).rows[0].id
        const edition = (await db.query<{ id: string }>(
            "INSERT INTO public.event_editions(series_id,name,year,date_precision,start_date,end_date,legacy_event_id) VALUES($1,'Ai4 2026',2026,'exact','2026-08-04','2026-08-06',$2) RETURNING id",
            [series, event],
        )).rows[0].id
        await assert.rejects(db.query(
            "INSERT INTO public.event_editions(series_id,name,year,legacy_event_id) VALUES($1,'Ai4 2026 copy',2026,$2)", [series, event],
        ), /duplicate key/)
        await assert.rejects(db.query(
            "INSERT INTO public.event_editions(series_id,name,year,start_date,end_date) VALUES($1,'Backwards',2026,'2026-08-06','2026-08-04')", [series],
        ), /check constraint/)
        const participation = (await db.query<{ id: string }>(
            "INSERT INTO public.company_participations(edition_id,participation_type,stage) VALUES($1,'sponsor','completed') RETURNING id", [edition],
        )).rows[0].id
        await db.query("INSERT INTO public.participation_costs(participation_id,item,amount) VALUES($1,'Sponsor package',16870)", [participation])
        await assert.rejects(db.query(
            "INSERT INTO public.sources(source_type,storage_path,visibility) VALUES('prospectus','a/b.pdf','public')",
        ), /check constraint/)

        const missing = (await db.query<{ missing: string[] }>('SELECT missing FROM public.atlas_missing_required WHERE edition_id=$1', [edition])).rows[0].missing
        for (const field of ['organizer', 'website_url', 'frequency', 'format', 'categories', 'description', 'location', 'venue', 'attendance_mode', 'status', 'accepts_exhibitors', 'accepts_sponsors']) {
            assert.ok(missing.includes(field), field)
        }
        assert.ok(!missing.includes('start_date'))

        // Members cannot delete; nothing is removed.
        assert.equal((await db.query('DELETE FROM public.participation_costs RETURNING id')).rows.length, 0)
        assert.equal((await db.query('DELETE FROM public.event_series RETURNING id')).rows.length, 0)

        // Outsiders see nothing and cannot write.
        await asUser(db, outsider)
        assert.equal((await db.query('SELECT * FROM public.event_editions')).rows.length, 0)
        assert.equal((await db.query('SELECT * FROM public.atlas_missing_required')).rows.length, 0)
        assert.equal((await db.query('SELECT * FROM public.participation_costs')).rows.length, 0)
        await assert.rejects(db.query("INSERT INTO public.event_series(name) VALUES('Intruder')"), /row-level security/)

        await db.exec('RESET ROLE; SET ROLE anon')
        await assert.rejects(db.query('SELECT * FROM public.event_series'), /permission denied/)

        // Even an administrator cannot delete an edition that carries participation history.
        await db.exec(`RESET ROLE; UPDATE public.eventra_members SET role='admin' WHERE user_id='${colleague}'`)
        await asUser(db, colleague)
        await assert.rejects(db.query('DELETE FROM public.event_series WHERE id=$1', [series]), /foreign key/)
        await db.query('DELETE FROM public.company_participations WHERE id=$1', [participation])
        assert.equal((await db.query('SELECT * FROM public.participation_costs')).rows.length, 0)
        assert.equal((await db.query('DELETE FROM public.event_series WHERE id=$1 RETURNING id', [series])).rows.length, 1)
        assert.equal((await db.query('SELECT * FROM public.event_editions')).rows.length, 0)
    } finally { await db.close() }
})

test('accepting a parsed document writes everything once, with evidence, or nothing', async () => {
    const db = await database()
    try {
        await asUser(db, owner)
        const series = (await db.query<{ id: string }>("INSERT INTO public.event_series(name) VALUES('AIDDD') RETURNING id")).rows[0].id
        const edition = (await db.query<{ id: string }>("INSERT INTO public.event_editions(series_id,name,year,date_precision,status) VALUES($1,'AIDDD 2027',2027,'tba','tba') RETURNING id", [series])).rows[0].id
        const source = (await db.query<{ id: string }>("INSERT INTO public.sources(source_type,storage_path,visibility,title) VALUES('prospectus','x/p.pdf','internal','p.pdf') RETURNING id")).rows[0].id
        const doc = (await db.query<{ id: string }>("INSERT INTO public.edition_documents(edition_id,source_id,doc_type,parse_status) VALUES($1,$2,'prospectus','review') RETURNING id", [edition, source])).rows[0].id
        const payload = {
            edition: { start_date: '2027-10-26', end_date: '2027-10-28', venue: 'Boston Marriott Copley Place' },
            audience: { expected_attendees: 800, job_levels: { Director: 40 } },
            logistics: { service_contractors: ['Freeman'], lead_capture_method: 'Swapcard' },
            facts: [{ field_key: 'start_date', value: '2027-10-26', quote: 'October 26-28, 2027', page: 2 }],
            packages: [{ name: 'Exhibitor package', package_type: 'booth', price: 14000, currency: 'USD', benefits: ['Booth', '2 passes'], quote: 'Exhibitor package: $14,000', page: 3 }],
            deadlines: [{ deadline_type: 'move_in', label: 'Set-up', due_date: '2027-10-26' }],
            tickets: [{ name: 'Full pass', price: 3000, currency: 'USD' }],
            contacts: [{ name: 'Amy Butler', role: 'exhibits', email: 'amy@example.test' }],
        }
        await asUser(db, outsider)
        await assert.rejects(db.query('SELECT public.apply_atlas_document($1,$2)', [doc, payload]), /Membership required/)
        await asUser(db, owner)
        // A bad value rolls the whole thing back.
        await assert.rejects(db.query('SELECT public.apply_atlas_document($1,$2)', [doc, { ...payload, deadlines: [{ deadline_type: 'not_a_type', due_date: '2027-10-26' }] }]), /check constraint/)
        assert.equal((await db.query('SELECT * FROM public.sponsor_packages')).rows.length, 0)
        await db.query('SELECT public.apply_atlas_document($1,$2)', [doc, payload])
        const e = (await db.query<any>('SELECT start_date::text, end_date::text, date_precision, status, venue FROM public.event_editions WHERE id=$1', [edition])).rows[0]
        assert.deepEqual(e, { start_date: '2027-10-26', end_date: '2027-10-28', date_precision: 'exact', status: 'announced', venue: 'Boston Marriott Copley Place' })
        assert.equal((await db.query<any>('SELECT expected_attendees FROM public.edition_audience')).rows[0].expected_attendees, 800)
        assert.deepEqual((await db.query<any>('SELECT service_contractors FROM public.edition_logistics')).rows[0].service_contractors, ['Freeman'])
        assert.deepEqual((await db.query<any>('SELECT benefits, source_id, quote, page FROM public.sponsor_packages')).rows[0], { benefits: ['Booth', '2 passes'], source_id: source, quote: 'Exhibitor package: $14,000', page: 3 })
        const fact = (await db.query<any>('SELECT source_id, page, verified_by FROM public.edition_facts')).rows[0]
        assert.deepEqual(fact, { source_id: source, page: 2, verified_by: owner })
        assert.equal((await db.query<any>('SELECT parse_status FROM public.edition_documents WHERE id=$1', [doc])).rows[0].parse_status, 'done')
        // Applying twice is refused.
        await assert.rejects(db.query('SELECT public.apply_atlas_document($1,$2)', [doc, payload]), /not waiting for review/)
        assert.equal((await db.query('SELECT * FROM public.edition_deadlines')).rows.length, 1)
    } finally { await db.close() }
})

test('accepting only a new start date keeps a still-valid end date', async () => {
    const db = await database()
    try {
        await asUser(db, owner)
        const series = (await db.query<{ id: string }>("INSERT INTO public.event_series(name) VALUES('AMIA') RETURNING id")).rows[0].id
        const edition = (await db.query<{ id: string }>("INSERT INTO public.event_editions(series_id,name,year,date_precision,start_date,end_date) VALUES($1,'AMIA 2027',2027,'exact','2027-11-07','2027-11-10') RETURNING id", [series])).rows[0].id
        const source = (await db.query<{ id: string }>("INSERT INTO public.sources(source_type) VALUES('manual') RETURNING id")).rows[0].id
        const insertDoc = async () => (await db.query<{ id: string }>("INSERT INTO public.edition_documents(edition_id,source_id,doc_type,parse_status) VALUES($1,$2,'exhibitor_manual','review') RETURNING id", [edition, source])).rows[0].id
        await db.query('SELECT public.apply_atlas_document($1,$2)', [await insertDoc(), { edition: { start_date: '2027-11-06' } }])
        assert.equal((await db.query<any>('SELECT end_date::text FROM public.event_editions')).rows[0].end_date, '2027-11-10')
        await db.query('SELECT public.apply_atlas_document($1,$2)', [await insertDoc(), { edition: { start_date: '2027-11-12' } }])
        assert.equal((await db.query<any>('SELECT end_date FROM public.event_editions')).rows[0].end_date, null)
    } finally { await db.close() }
})

test('the crawler only claims upcoming editions with a website, one run at a time', async () => {
    const db = await database()
    try {
        await asUser(db, owner)
        const series = (await db.query<{ id: string }>("INSERT INTO public.event_series(name,website_url) VALUES('Ai4','https://ai4.io') RETURNING id")).rows[0].id
        const noSite = (await db.query<{ id: string }>("INSERT INTO public.event_series(name) VALUES('No site') RETURNING id")).rows[0].id
        const add = async (s: string, name: string, cols: Record<string, string>) => {
            const keys = Object.keys(cols)
            return (await db.query<{ id: string }>(
                `INSERT INTO public.event_editions(series_id,name,year${keys.map((k) => `,${k}`).join('')}) VALUES($1,$2,2027${keys.map((_, i) => `,$${i + 3}`).join('')}) RETURNING id`,
                [s, name, ...Object.values(cols)],
            )).rows[0].id
        }
        const upcoming = await add(series, 'Ai4 2099', { start_date: '2099-08-03', date_precision: 'exact' })
        const past = await add(series, 'Ai4 2020', { start_date: '2020-08-03', date_precision: 'exact' })
        await add(series, 'Ai4 TBA', { status: 'tba' })
        await add(noSite, 'No site 2027', { status: 'tba' })
        await add(series, 'Done', { status: 'completed' })
        await assert.rejects(db.query('SELECT * FROM public.claim_atlas_crawl(10)'), /permission denied/)
        await db.exec('RESET ROLE; SET ROLE service_role')
        const first = (await db.query<{ edition_name: string }>('SELECT * FROM public.claim_atlas_crawl(10)')).rows.map((r) => r.edition_name).sort()
        assert.deepEqual(first, ['Ai4 2099', 'Ai4 TBA'])
        assert.equal((await db.query('SELECT * FROM public.claim_atlas_crawl(10)')).rows.length, 0) // leased
        assert.equal((await db.query('SELECT * FROM public.claim_atlas_crawl_one($1)', [upcoming])).rows.length, 0)
        await db.query('UPDATE public.event_editions SET crawl_lease_until=NULL WHERE id=$1', [upcoming])
        assert.equal((await db.query('SELECT * FROM public.claim_atlas_crawl_one($1)', [upcoming])).rows.length, 1)
        assert.equal((await db.query('SELECT * FROM public.claim_atlas_crawl_one($1)', [past])).rows.length, 0)
    } finally { await db.close() }
})

test('reviewing a detected change writes the value and its evidence once', async () => {
    const db = await database()
    try {
        await asUser(db, owner)
        const series = (await db.query<{ id: string }>("INSERT INTO public.event_series(name) VALUES('AMIA') RETURNING id")).rows[0].id
        const edition = (await db.query<{ id: string }>("INSERT INTO public.event_editions(series_id,name,year,date_precision,start_date,end_date,venue) VALUES($1,'AMIA 2027',2027,'exact','2027-11-06','2027-11-10','Old Hall') RETURNING id", [series])).rows[0].id
        const source = (await db.query<{ id: string }>("INSERT INTO public.sources(source_type,url) VALUES('official_site','https://amia.org') RETURNING id")).rows[0].id
        await db.query("INSERT INTO public.edition_facts(edition_id,field_key,value,source_id,is_current) VALUES($1,'venue',$2,$3,false)", [edition, JSON.stringify('Hilton San Diego Bayfront'), source])
        const change = async (field: string, value: unknown) => (await db.query<{ id: string }>(
            "INSERT INTO public.edition_changes(edition_id,field_key,old_value,new_value,source_id) VALUES($1,$2,'null',$3,$4) RETURNING id",
            [edition, field, JSON.stringify(value), source],
        )).rows[0].id
        const venue = await change('venue', 'Hilton San Diego Bayfront')
        const start = await change('start_date', '2027-11-07')
        const attendees = await change('audience.expected_attendees', 2300)
        const bad = await change('owner_id', 'x')
        await db.query('SELECT public.review_atlas_change($1,true)', [venue])
        await db.query('SELECT public.review_atlas_change($1,true)', [start])
        await db.query('SELECT public.review_atlas_change($1,true)', [attendees])
        await assert.rejects(db.query('SELECT public.review_atlas_change($1,true)', [bad]), /Unsupported field/)
        await db.query('SELECT public.review_atlas_change($1,false)', [bad])
        await assert.rejects(db.query('SELECT public.review_atlas_change($1,true)', [venue]), /already reviewed/)
        const e = (await db.query<any>('SELECT venue, start_date::text FROM public.event_editions')).rows[0]
        assert.deepEqual(e, { venue: 'Hilton San Diego Bayfront', start_date: '2027-11-07' })
        assert.equal((await db.query<any>('SELECT expected_attendees FROM public.edition_audience')).rows[0].expected_attendees, 2300)
        assert.equal((await db.query<any>("SELECT is_current FROM public.edition_facts WHERE field_key='venue'")).rows[0].is_current, true)
        assert.deepEqual((await db.query<any>('SELECT status FROM public.edition_changes ORDER BY status')).rows.map((r) => r.status), ['accepted', 'accepted', 'accepted', 'dismissed'])
        await asUser(db, outsider)
        await assert.rejects(db.query('SELECT public.review_atlas_change($1,false)', [venue]), /Membership required/)
    } finally { await db.close() }
})
