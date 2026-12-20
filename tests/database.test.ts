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
        CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,raw_user_meta_data jsonb DEFAULT '{}',email_confirmed_at timestamptz DEFAULT now());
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
            hotels: [
                { name: 'Boston Marriott Copley Place', nightly_rate: 289, currency: 'USD', booking_deadline: '2027-09-25', booking_url: 'javascript:alert(1)', quote: 'Boston Marriott Copley Place: $289 per night until September 25', page: 4 },
                { name: 'Already Listed Inn', quote: 'Already Listed Inn', page: 4 },
            ],
        }
        await db.query("INSERT INTO public.edition_hotels(edition_id,name,nightly_rate,currency) VALUES($1,'already listed inn',199,'USD')", [edition])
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
        // Hotels: new ones are added with their evidence, an unsafe link is dropped, a listed one is left as it was.
        const hotels = (await db.query<any>('SELECT name, nightly_rate::text, booking_url, booking_deadline::text, source_id, page FROM public.edition_hotels ORDER BY lower(name)')).rows
        assert.deepEqual(hotels, [
            { name: 'already listed inn', nightly_rate: '199.00', booking_url: null, booking_deadline: null, source_id: null, page: null },
            { name: 'Boston Marriott Copley Place', nightly_rate: '289.00', booking_url: null, booking_deadline: '2027-09-25', source_id: source, page: 4 },
        ])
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

test('trip requests: supervisor approval, payer booking, company isolation', async () => {
    const db = await database()
    const payer = '10000000-0000-4000-8000-000000000004'
    const admin = '10000000-0000-4000-8000-000000000005'
    const stranger = '10000000-0000-4000-8000-000000000006'
    const otherOrg = '7d0c3a52-5b8e-4c3e-9f1a-0a5e1c0000ff'
    const traveler = colleague, supervisor = owner
    try {
        await db.exec(`RESET ROLE;
            INSERT INTO auth.users(id,email) VALUES('${payer}','payer@example.test'),('${admin}','admin@example.test'),('${stranger}','stranger@example.test');
            INSERT INTO public.organizations(id,name) VALUES('${otherOrg}','Other Co');
            INSERT INTO public.eventra_members(user_id,role,organization_id) SELECT '${payer}','member',organization_id FROM public.eventra_members WHERE user_id='${owner}';
            INSERT INTO public.eventra_members(user_id,role,organization_id) SELECT '${admin}','admin',organization_id FROM public.eventra_members WHERE user_id='${owner}';
            INSERT INTO public.eventra_members(user_id,role,organization_id) VALUES('${stranger}','admin','${otherOrg}');`)
        await asUser(db, owner)
        const series = (await db.query<{ id: string }>("INSERT INTO public.event_series(name) VALUES('Ai4') RETURNING id")).rows[0].id
        const edition = (await db.query<{ id: string }>("INSERT INTO public.event_editions(series_id,name,year,date_precision,start_date,end_date) VALUES($1,'Ai4 2027',2027,'exact','2027-08-02','2027-08-05') RETURNING id", [series])).rows[0].id

        // The traveler drafts a request; workflow fields cannot be set directly.
        await asUser(db, traveler)
        const trip = (await db.query<{ id: string; status: string; currency: string }>(
            "INSERT INTO public.trip_requests(edition_id,status,version,depart_on,return_on,origin_airport) VALUES($1,'approved',7,'2027-07-28','2027-08-06','DFW') RETURNING id,status,currency", [edition])).rows[0]
        assert.deepEqual([trip.status, trip.currency], ['draft', 'USD'])
        await assert.rejects(db.query("UPDATE public.trip_requests SET status='approved' WHERE id=$1", [trip.id]), /submit, decision or cancel/)
        const item = (kind: string, label: string, unit: number | null, qty: number, occupants: number, amount: number | null) => db.query<{ id: string }>(
            'INSERT INTO public.trip_request_items(trip_request_id,kind,label,unit_minor,quantity,occupants,amount_minor,booking_status) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id',
            [trip.id, kind, label, unit, qty, occupants, amount, 'paid'])
        const ticket = (await item('ticket', 'Standard Pass', null, 1, 1, 159500)).rows[0].id
        // Shared room: $300 a night is within two people's $200 caps; each pays half.
        const hotel = (await item('hotel', 'Venetian, shared', 30000, 5, 2, 75000)).rows[0].id
        // Meals: $360 over 6 days is above the $50 a day standard.
        await item('meals', 'Meals', 6000, 6, 1, 36000)
        const flight = (await item('flight', 'DFW-LAS', null, 1, 1, null)).rows[0].id
        assert.equal((await db.query<{ booking_status: string }>('SELECT booking_status FROM public.trip_request_items WHERE id=$1', [ticket])).rows[0].booking_status, 'planned')

        await assert.rejects(db.query('SELECT public.submit_trip_request($1)', [trip.id]), /No supervisor is set/)
        await assert.rejects(db.query('INSERT INTO public.member_settings(user_id,supervisor_user_id) VALUES($1,$2)', [traveler, supervisor]), /Only an administrator/)
        await db.query("INSERT INTO public.member_settings(user_id,home_city,home_airport) VALUES($1,'Dallas','DFW')", [traveler])
        await asUser(db, admin)
        await db.query('UPDATE public.member_settings SET supervisor_user_id=$2 WHERE user_id=$1', [traveler, supervisor])
        await assert.rejects(db.query('INSERT INTO public.member_settings(user_id,supervisor_user_id) VALUES($1,$2)', [supervisor, stranger]), /same company/)

        await asUser(db, traveler)
        await assert.rejects(db.query('SELECT public.submit_trip_request($1)', [trip.id]), /without one/)
        await db.query('UPDATE public.trip_request_items SET amount_minor=48000 WHERE id=$1', [flight])
        await assert.rejects(db.query('SELECT public.submit_trip_request($1)', [trip.id]), /reason for the dates/)
        await db.query("UPDATE public.trip_requests SET date_reason='Pre-show customer workshop', depart_on='2027-07-31' WHERE id=$1", [trip.id])
        await assert.rejects(db.query('SELECT public.submit_trip_request($1)', [trip.id]), /over the company policy/)
        const submitted = (await db.query<{ r: { version: number; total_minor: number; over_policy: boolean } }>("SELECT public.submit_trip_request($1,'Team dinner with a customer') AS r", [trip.id])).rows[0].r
        assert.equal(submitted.version, 1)
        assert.equal(submitted.total_minor, 159500 + 75000 + 36000 + 48000)
        assert.equal(submitted.over_policy, true)
        // Submitted: the traveler can no longer edit.
        assert.equal((await db.query("UPDATE public.trip_requests SET notes='x' WHERE id=$1", [trip.id])).affectedRows, 0)
        await assert.rejects(db.query("INSERT INTO public.trip_request_items(trip_request_id,kind,label,amount_minor) VALUES($1,'other','Late add',100)", [trip.id]), /row-level security/)
        await assert.rejects(db.query("SELECT public.decide_trip_request($1,1,'approved')", [trip.id]), /your own request/)

        // Another company sees nothing and cannot act.
        await asUser(db, stranger)
        assert.equal((await db.query('SELECT * FROM public.trip_requests')).rows.length, 0)
        assert.equal((await db.query('SELECT * FROM public.trip_request_items')).rows.length, 0)
        assert.equal((await db.query('SELECT * FROM public.member_settings')).rows.length, 0)
        assert.equal((await db.query('SELECT * FROM public.list_org_members()')).rows.length, 1)
        await assert.rejects(db.query("SELECT public.decide_trip_request($1,1,'approved')", [trip.id]), /not found/)
        // The payer does not see it before approval.
        await asUser(db, payer)
        assert.equal((await db.query('SELECT * FROM public.trip_requests')).rows.length, 0)

        await asUser(db, supervisor)
        assert.equal((await db.query('SELECT * FROM public.trip_requests')).rows.length, 1)
        await assert.rejects(db.query("SELECT public.decide_trip_request($1,1,'returned')", [trip.id]), /Say why/)
        await assert.rejects(db.query("SELECT public.decide_trip_request($1,2,'approved')", [trip.id]), /changed since you opened it/)
        await db.query("SELECT public.decide_trip_request($1,1,'approved','OK')", [trip.id])
        await assert.rejects(db.query("SELECT public.decide_trip_request($1,1,'approved')", [trip.id]), /not waiting for a decision/)

        // Approval puts the traveler on the event's list for that year, creating the company's record when there was none.
        const listed = (await db.query<{ user_id: string; role: string; status: string; trip_request_id: string; participation_type: string; owner_id: string }>(
            'SELECT a.user_id, a.role, a.status, a.trip_request_id, p.participation_type, p.owner_id FROM public.participation_attendees a JOIN public.company_participations p ON p.id = a.participation_id WHERE p.edition_id=$1', [edition])).rows
        assert.deepEqual(listed, [{ user_id: traveler, role: 'attendee', status: 'planned', trip_request_id: trip.id, participation_type: 'attendee', owner_id: traveler }])
        // Any member sees what travel adds up to for the event, without seeing anyone's request; another company sees nothing.
        await asUser(db, payer)
        assert.equal((await db.query('SELECT * FROM public.trip_requests')).rows.length, 0)
        const travel = (await db.query<{ edition_id: string; currency: string; trips: number; planned_minor: string; actual_minor: string; unpriced: number }>('SELECT * FROM public.edition_travel_totals()')).rows
        assert.deepEqual(travel.map((t) => [t.edition_id, t.currency, t.trips, Number(t.planned_minor), Number(t.actual_minor), t.unpriced]), [[edition, 'USD', 1, 318500, 0, 0]])
        await asUser(db, stranger)
        assert.equal((await db.query('SELECT * FROM public.edition_travel_totals()')).rows.length, 0)

        await asUser(db, traveler)
        assert.equal((await db.query('UPDATE public.organizations SET payer_user_id=$1', [traveler])).affectedRows, 0)
        await asUser(db, admin)
        await db.query('UPDATE public.organizations SET payer_user_id=$1', [payer])
        await assert.rejects(db.query('UPDATE public.organizations SET payer_user_id=$1', [stranger]), /payer must be a member/)

        await asUser(db, payer)
        assert.equal((await db.query('SELECT * FROM public.trip_requests')).rows.length, 1)
        await assert.rejects(db.query("SELECT public.record_trip_booking($1,'paid')", [ticket]), /amount actually paid/)
        assert.equal((await db.query<{ s: string }>("SELECT public.record_trip_booking($1,'booked',null,'REG-1') AS s", [ticket])).rows[0].s, 'booking')
        // Booking fields only change through record_trip_booking.
        assert.equal((await db.query('UPDATE public.trip_request_items SET actual_minor=1 WHERE id=$1', [hotel])).affectedRows, 0)

        await asUser(db, traveler)
        await assert.rejects(db.query('SELECT public.withdraw_trip_request($1)', [trip.id]), /Booking has started/)
        await db.query("SELECT public.cancel_trip_request($1,'Event moved')", [trip.id])
        const after = (await db.query<{ id: string; booking_status: string }>('SELECT id, booking_status FROM public.trip_request_items')).rows
        assert.equal(after.find((r) => r.id === ticket)?.booking_status, 'booked')
        assert.equal(after.find((r) => r.id === hotel)?.booking_status, 'cancelled')
        assert.equal((await db.query<{ status: string }>('SELECT status FROM public.trip_requests WHERE id=$1', [trip.id])).rows[0].status, 'cancelled')
        // A cancelled trip marks the person as not going, and its money leaves the event's travel total.
        assert.equal((await db.query<{ status: string }>('SELECT status FROM public.participation_attendees WHERE trip_request_id=$1', [trip.id])).rows[0].status, 'cancelled')
        assert.equal((await db.query('SELECT * FROM public.edition_travel_totals()')).rows.length, 0)
        // A new request for the same edition is allowed once the old one is cancelled, but only one live one.
        await db.query('INSERT INTO public.trip_requests(edition_id) VALUES($1)', [edition])
        await assert.rejects(db.query('INSERT INTO public.trip_requests(edition_id) VALUES($1)', [edition]), /duplicate key/)

        await asUser(db, supervisor)
        const approvals = (await db.query<{ version: number; decision: string; total_minor: string; over_policy: boolean }>('SELECT version, decision, total_minor, over_policy FROM public.trip_approvals')).rows
        assert.deepEqual(approvals.map((a) => [a.version, a.decision, Number(a.total_minor), a.over_policy]), [[1, 'approved', 318500, true]])
    } finally { await db.close() }
})

test('the company profile is shared within a company and invisible to others', async () => {
    const db = await database()
    const stranger = '10000000-0000-4000-8000-000000000007'
    try {
        await db.exec(`RESET ROLE;
            INSERT INTO auth.users(id,email) VALUES('${stranger}','s@example.test');
            INSERT INTO public.organizations(id,name) VALUES('7d0c3a52-5b8e-4c3e-9f1a-0a5e1c0000fe','Other Co');
            INSERT INTO public.eventra_members(user_id,role,organization_id) VALUES('${stranger}','member','7d0c3a52-5b8e-4c3e-9f1a-0a5e1c0000fe');`)
        await asUser(db, owner)
        const created = (await db.query<{ user_id: string; organization_id: string }>(
            "INSERT INTO public.company_intelligence(company_description,core_products,user_id,organization_id) VALUES('Cloud services','[\"GPU cloud\"]',$1,$2) RETURNING user_id, organization_id",
            [colleague, '7d0c3a52-5b8e-4c3e-9f1a-0a5e1c0000fe'])).rows[0]
        // The company and editor come from the session, not from the request.
        assert.equal(created.user_id, owner)
        assert.equal(created.organization_id, '7d0c3a52-5b8e-4c3e-9f1a-0a5e1c000001')
        await assert.rejects(db.query("INSERT INTO public.company_intelligence(company_description) VALUES('Second profile')"), /duplicate key/)
        await asUser(db, colleague)
        assert.equal((await db.query<{ company_description: string }>('SELECT company_description FROM public.company_intelligence')).rows[0].company_description, 'Cloud services')
        await db.query("UPDATE public.company_intelligence SET company_description='GPU cloud and managed AI'")
        assert.equal((await db.query<{ user_id: string }>('SELECT user_id FROM public.company_intelligence')).rows[0].user_id, colleague)
        assert.equal((await db.query('DELETE FROM public.company_intelligence')).affectedRows, 0)
        await asUser(db, stranger)
        assert.equal((await db.query('SELECT * FROM public.company_intelligence')).rows.length, 0)
        assert.equal((await db.query("UPDATE public.company_intelligence SET company_description='x'")).affectedRows, 0)
        await db.query("INSERT INTO public.company_intelligence(company_description) VALUES('Other business')")
        await asUser(db, owner)
        assert.equal((await db.query('SELECT * FROM public.company_intelligence')).rows.length, 1)
    } finally { await db.close() }
})

test('events created from Discover land in the library, linked once, without duplicates', async () => {
    const db = await database()
    const result = (name: string, url: string, organizer: string, city = 'Las Vegas') => JSON.stringify({ search: {
        name, sources: [{ kind: 'official_edition', url }],
        resolved: {
            city: { value: city, status: 'verified', evidence: [{ quote: `Held in ${city}`, sourceUrl: url, status: 'verified' }] },
            country: { value: 'United States', status: 'verified', evidence: [{ quote: 'USA', sourceUrl: url, status: 'verified' }] },
            organizer: { value: organizer, status: 'verified', evidence: [] },
            series: { value: null, status: 'unknown', evidence: [] },
            start_date: { value: '2028-08-01', status: 'verified', evidence: [{ quote: 'August 1-3, 2028', sourceUrl: url, status: 'verified' }] },
        },
    } })
    const create = async (name: string, start: string | null, metadata: string) => (await db.query<{ id: string }>(
        'INSERT INTO public.events(name,event_type,owner_id,start_date,end_date,metadata) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',
        [name, 'Summit', owner, start, start, metadata])).rows[0].id
    try {
        await asUser(db, owner)
        // An existing series with its 2027 edition already linked to another event.
        const series = (await db.query<{ id: string }>("INSERT INTO public.event_series(name,organizer,website_url) VALUES('Ai4','Ai4','https://ai4.io/') RETURNING id")).rows[0].id
        await db.query("INSERT INTO public.event_editions(series_id,name,year,legacy_event_id) VALUES($1,'Ai4 2027',2027,$2)", [series, event])

        // Same website, next year: the series is reused and a 2028 edition is created and linked.
        const e2028 = await create('Ai4 2028', '2028-08-01', result('Ai4 2028', 'https://www.ai4.io/vegas', 'Ai4'))
        const edition = (await db.query<any>('SELECT e.id, e.series_id, e.year, e.city, e.date_precision, e.legacy_event_id, p.participation_type, p.event_id FROM public.event_editions e JOIN public.company_participations p ON p.edition_id = e.id WHERE e.legacy_event_id = $1', [e2028])).rows[0]
        assert.deepEqual([edition.series_id, edition.year, edition.city, edition.date_precision, edition.participation_type, edition.event_id], [series, 2028, 'Las Vegas', 'exact', 'watching', e2028])
        assert.deepEqual((await db.query<any>('SELECT field_key, quote FROM public.edition_facts WHERE edition_id=$1 ORDER BY field_key', [edition.id])).rows.map((f) => f.field_key), ['city', 'country', 'start_date'])
        // Linking again changes nothing.
        assert.equal((await db.query<{ r: string }>('SELECT public.link_event_to_library($1) AS r', [e2028])).rows[0].r, edition.id)
        assert.equal((await db.query('SELECT * FROM public.event_editions')).rows.length, 2)

        // A duplicate of an event already in the library is left unlinked, not duplicated.
        const dup = await create('Ai4 2027 (copy)', '2027-08-02', result('Ai4 2027', 'https://ai4.io/', 'Ai4'))
        assert.equal((await db.query('SELECT * FROM public.event_editions WHERE legacy_event_id=$1', [dup])).rows.length, 0)
        assert.equal((await db.query('SELECT * FROM public.event_editions')).rows.length, 2)

        // A new event series: created from the search result, named without the year.
        const fresh = await create('HLTH 2028', '2028-10-15', result('HLTH 2028', 'https://www.hlth.com/2028', 'HLTH Inc.'))
        const s = (await db.query<any>('SELECT s.name, s.organizer, s.website_url FROM public.event_series s JOIN public.event_editions e ON e.series_id=s.id WHERE e.legacy_event_id=$1', [fresh])).rows[0]
        assert.deepEqual(s, { name: 'HLTH', organizer: 'HLTH Inc.', website_url: 'https://www.hlth.com/' })

        // No year anywhere: nothing is created, and the event itself is still saved.
        const undated = await create('Some Summit', null, result('Some Summit', 'https://some.example/', 'X'))
        assert.equal((await db.query('SELECT * FROM public.event_editions WHERE legacy_event_id=$1', [undated])).rows.length, 0)
        // Events typed in by hand are not touched.
        const manual = (await db.query<{ id: string }>("INSERT INTO public.events(name,event_type,owner_id,start_date) VALUES('Manual 2028','Summit',$1,'2028-01-01') RETURNING id", [owner])).rows[0].id
        assert.equal((await db.query('SELECT * FROM public.event_editions WHERE legacy_event_id=$1', [manual])).rows.length, 0)
        await asUser(db, outsider)
        await assert.rejects(db.query('SELECT public.link_event_to_library($1)', [manual]), /Membership required/)
    } finally { await db.close() }
})

test('participation history: attendees, stays and reviews belong to the company', async () => {
    const db = await database()
    const admin = '10000000-0000-4000-8000-000000000008'
    const stranger = '10000000-0000-4000-8000-000000000009'
    const otherOrg = '7d0c3a52-5b8e-4c3e-9f1a-0a5e1c0000fd'
    const pilotOrg = '7d0c3a52-5b8e-4c3e-9f1a-0a5e1c000001'
    try {
        await db.exec(`RESET ROLE;
            INSERT INTO auth.users(id,email) VALUES('${admin}','admin2@example.test'),('${stranger}','stranger2@example.test');
            INSERT INTO public.organizations(id,name) VALUES('${otherOrg}','Other Co');
            INSERT INTO public.eventra_members(user_id,role,organization_id) VALUES('${admin}','admin','${pilotOrg}'),('${stranger}','admin','${otherOrg}');`)
        await asUser(db, owner)
        const series = (await db.query<{ id: string }>("INSERT INTO public.event_series(name) VALUES('Ai4') RETURNING id")).rows[0].id
        const edition = (await db.query<{ id: string }>("INSERT INTO public.event_editions(series_id,name,year) VALUES($1,'Ai4 2026',2026) RETURNING id", [series])).rows[0].id
        const participation = (await db.query<{ id: string }>("INSERT INTO public.company_participations(edition_id,participation_type,owner_names) VALUES($1,'exhibitor','Owner') RETURNING id", [edition])).rows[0].id

        // The company and the author come from the session, not from the request.
        const person = (await db.query<{ id: string; organization_id: string; created_by: string; status: string; is_demo: boolean }>(
            "INSERT INTO public.participation_attendees(participation_id,name,role,organization_id,created_by) VALUES($1,'Pat Former','booth_staff',$2,$3) RETURNING id, organization_id, created_by, status, is_demo",
            [participation, otherOrg, colleague])).rows[0]
        assert.deepEqual([person.organization_id, person.created_by, person.status, person.is_demo], [pilotOrg, owner, 'planned', false])
        await assert.rejects(db.query("INSERT INTO public.participation_attendees(participation_id,name) VALUES($1,' pat former ')", [participation]), /duplicate key/)
        // A linked account must be a member of the same company; a name alone is always allowed.
        await assert.rejects(db.query("INSERT INTO public.participation_attendees(participation_id,name,user_id) VALUES($1,'Stranger',$2)", [participation, stranger]), /member of this company/)
        await assert.rejects(db.query("INSERT INTO public.participation_attendees(participation_id,name,user_id) VALUES($1,'Outsider',$2)", [participation, outsider]), /member of this company/)
        await db.query("INSERT INTO public.participation_attendees(participation_id,name,user_id,role) VALUES($1,'Colleague',$2,'owner')", [participation, colleague])
        await assert.rejects(db.query("INSERT INTO public.participation_attendees(participation_id,name,user_id) VALUES($1,'Colleague again',$2)", [participation, colleague]), /duplicate key/)

        // Lodging: unknown amounts stay NULL; dates must be in order.
        await asUser(db, colleague)
        const stay = (await db.query<{ id: string; organization_id: string; total_minor: string | null; currency: string }>(
            "INSERT INTO public.attendee_stays(attendee_id,hotel_name,check_in,check_out,organization_id) VALUES($1,'Venetian','2026-08-10','2026-08-13',$2) RETURNING id, organization_id, total_minor, currency",
            [person.id, otherOrg])).rows[0]
        assert.deepEqual([stay.organization_id, stay.total_minor, stay.currency], [pilotOrg, null, 'USD'])
        await assert.rejects(db.query("INSERT INTO public.attendee_stays(attendee_id,hotel_name,check_in,check_out) VALUES($1,'Venetian','2026-08-13','2026-08-13')", [person.id]), /check constraint/)
        await assert.rejects(db.query("INSERT INTO public.attendee_stays(attendee_id,hotel_name,total_minor) VALUES($1,'Venetian',-1)", [person.id]), /check constraint/)
        await db.query('UPDATE public.attendee_stays SET nightly_rate_minor=18900, total_minor=56700 WHERE id=$1', [stay.id])

        // One review per participation; the last editor is recorded.
        await db.query("INSERT INTO public.participation_reviews(participation_id,rating,go_again,leads_captured,summary) VALUES($1,4,'yes',37,'Good booth traffic')", [participation])
        await assert.rejects(db.query("INSERT INTO public.participation_reviews(participation_id,rating) VALUES($1,5)", [participation]), /duplicate key/)
        await assert.rejects(db.query("UPDATE public.participation_reviews SET rating=6"), /check constraint/)
        await asUser(db, owner)
        await db.query("UPDATE public.participation_reviews SET to_improve='Book the hotel earlier'")
        assert.deepEqual((await db.query<{ created_by: string; updated_by: string }>('SELECT created_by, updated_by FROM public.participation_reviews')).rows[0], { created_by: colleague, updated_by: owner })

        // A row cannot be moved to another participation or company.
        await db.query('UPDATE public.participation_attendees SET organization_id=$1, status=$2 WHERE id=$3', [otherOrg, 'attended', person.id])
        assert.deepEqual((await db.query<{ organization_id: string; status: string }>('SELECT organization_id, status FROM public.participation_attendees WHERE id=$1', [person.id])).rows[0], { organization_id: pilotOrg, status: 'attended' })

        // Another company and people outside any company see nothing and cannot attach to these rows.
        await asUser(db, stranger)
        for (const table of ['participation_attendees', 'attendee_stays', 'participation_reviews'])
            assert.equal((await db.query(`SELECT * FROM public.${table}`)).rows.length, 0)
        await assert.rejects(db.query("INSERT INTO public.attendee_stays(attendee_id,hotel_name) VALUES($1,'Other hotel')", [person.id]), /row-level security/)
        assert.equal((await db.query("UPDATE public.participation_attendees SET name='x'")).affectedRows, 0)
        // Each company keeps its own review of the same participation.
        await db.query("INSERT INTO public.participation_reviews(participation_id,rating) VALUES($1,2)", [participation])
        await asUser(db, outsider)
        await assert.rejects(db.query("INSERT INTO public.participation_attendees(participation_id,name) VALUES($1,'Nobody')", [participation]), /Membership required/)
        assert.equal((await db.query('SELECT * FROM public.participation_attendees')).rows.length, 0)

        // Removing: the person who added the row or a company administrator.
        await asUser(db, colleague)
        assert.equal((await db.query('DELETE FROM public.participation_attendees WHERE id=$1', [person.id])).affectedRows, 0)
        await asUser(db, admin)
        assert.equal((await db.query('SELECT * FROM public.participation_reviews')).rows.length, 1)
        assert.equal((await db.query('DELETE FROM public.participation_attendees WHERE id=$1', [person.id])).affectedRows, 1)
        assert.equal((await db.query('SELECT * FROM public.attendee_stays')).rows.length, 0)

        // Without a session the company must be given; demo rows are marked and removable in one statement.
        await db.exec("RESET ROLE; SELECT set_config('request.jwt.claim.sub','',false)")
        await assert.rejects(db.query("INSERT INTO public.participation_attendees(participation_id,name) VALUES($1,'No company')", [participation]), /null value/)
        await db.query("INSERT INTO public.participation_attendees(organization_id,participation_id,name,is_demo) VALUES($1,$2,'Alex Demo',true)", [pilotOrg, participation])
        await db.query("INSERT INTO public.participation_costs(participation_id,item,amount,is_demo) VALUES($1,'Demo booth',2500,true)", [participation])
        assert.equal((await db.query('DELETE FROM public.participation_attendees WHERE is_demo')).affectedRows, 1)
        assert.equal((await db.query('DELETE FROM public.participation_costs WHERE is_demo')).affectedRows, 1)
        assert.equal((await db.query('SELECT * FROM public.participation_attendees')).rows.length, 1)
    } finally { await db.close() }
})

test('the demo history script fills only empty participations, is marked and can be removed', async () => {
    const db = await database()
    const script = readFileSync('supabase/demo/participation_history_demo.sql', 'utf8')
    try {
        await asUser(db, owner)
        const series = (await db.query<{ id: string }>("INSERT INTO public.event_series(name) VALUES('Ai4') RETURNING id")).rows[0].id
        const edition = async (year: number, start: string | null, end: string | null, type: string) => {
            const id = (await db.query<{ id: string }>('INSERT INTO public.event_editions(series_id,name,year,start_date,end_date) VALUES($1,$2,$3,$4,$5) RETURNING id', [series, `Ai4 ${year}`, year, start, end])).rows[0].id
            return (await db.query<{ id: string }>("INSERT INTO public.company_participations(edition_id,participation_type,owner_names) VALUES($1,$2,'Owner') RETURNING id", [id, type])).rows[0].id
        }
        const past = await edition(2024, '2024-08-12', '2024-08-14', 'exhibitor')
        const future = await edition(2099, '2099-08-10', '2099-08-12', 'sponsor')
        const undated = await edition(2025, null, null, 'attendee')
        const watching = await edition(2026, '2026-08-10', '2026-08-12', 'watching')
        // Real rows that must be left alone.
        await db.query("INSERT INTO public.participation_attendees(participation_id,name) VALUES($1,'Real Person')", [future])
        await db.query("INSERT INTO public.participation_costs(participation_id,item,amount) VALUES($1,'Booth',14000)", [past])

        await db.exec("RESET ROLE; SELECT set_config('request.jwt.claim.sub','',false)")
        await db.exec(script)
        await db.exec(script)
        const people = (await db.query<{ participation_id: string; name: string; is_demo: boolean; status: string }>('SELECT participation_id, name, is_demo, status FROM public.participation_attendees')).rows
        assert.equal(people.filter((p) => p.participation_id === watching).length, 0)
        assert.deepEqual(people.filter((p) => p.participation_id === future).map((p) => p.name), ['Real Person'])
        assert.ok(people.filter((p) => p.participation_id === past).length >= 1)
        assert.ok(people.filter((p) => p.is_demo).every((p) => p.name.endsWith('(demo)')))
        assert.ok(people.filter((p) => p.participation_id === past).every((p) => p.status === 'attended'))
        const stays = (await db.query<{ participation_id: string; check_in: string | null; nights: number | null; nightly_rate_minor: string; total_minor: string | null }>(
            "SELECT a.participation_id, s.check_in::text, s.check_out - s.check_in AS nights, s.nightly_rate_minor, s.total_minor FROM public.attendee_stays s JOIN public.participation_attendees a ON a.id = s.attendee_id")).rows
        const pastStay = stays.find((s) => s.participation_id === past)!
        assert.deepEqual([pastStay.check_in, pastStay.nights, Number(pastStay.total_minor)], ['2024-08-11', 4, Number(pastStay.nightly_rate_minor) * 4])
        // No dates, no total: unknown stays unknown.
        assert.equal(stays.find((s) => s.participation_id === undated)!.total_minor, null)
        assert.deepEqual((await db.query<{ participation_id: string }>('SELECT participation_id FROM public.participation_reviews ORDER BY 1')).rows.map((r) => r.participation_id).sort(), [past, undated].sort())
        assert.equal((await db.query('SELECT * FROM public.participation_costs WHERE is_demo AND participation_id=$1', [past])).rows.length, 0)

        await db.exec('DELETE FROM public.participation_attendees WHERE is_demo; DELETE FROM public.participation_reviews WHERE is_demo; DELETE FROM public.participation_costs WHERE is_demo;')
        assert.deepEqual((await db.query<{ name: string }>('SELECT name FROM public.participation_attendees')).rows.map((r) => r.name), ['Real Person'])
        assert.equal((await db.query('SELECT * FROM public.attendee_stays')).rows.length, 0)
        assert.equal((await db.query('SELECT * FROM public.participation_reviews')).rows.length, 0)
        assert.deepEqual((await db.query<{ item: string }>('SELECT item FROM public.participation_costs')).rows.map((r) => r.item), ['Booth'])
    } finally { await db.close() }
})

test('administrators add, promote and remove members of their own company only', async () => {
    const db = await database()
    const admin = '10000000-0000-4000-8000-00000000000a'
    const newcomer = '10000000-0000-4000-8000-00000000000b'
    const unconfirmed = '10000000-0000-4000-8000-00000000000c'
    const stranger = '10000000-0000-4000-8000-00000000000d'
    const otherOrg = '7d0c3a52-5b8e-4c3e-9f1a-0a5e1c0000fc'
    const pilotOrg = '7d0c3a52-5b8e-4c3e-9f1a-0a5e1c000001'
    const members = async () => (await db.query<{ user_id: string; role: string; supervisor_user_id: string | null }>('SELECT user_id, role, supervisor_user_id FROM public.list_org_members()')).rows
    try {
        await db.exec(`RESET ROLE;
            INSERT INTO auth.users(id,email) VALUES('${admin}','admin3@example.test'),('${newcomer}','New.Person@Example.test'),('${stranger}','stranger3@example.test');
            INSERT INTO auth.users(id,email,email_confirmed_at) VALUES('${unconfirmed}','unconfirmed@example.test',NULL);
            INSERT INTO public.organizations(id,name) VALUES('${otherOrg}','Other Co');
            INSERT INTO public.eventra_members(user_id,role,organization_id) VALUES('${admin}','admin','${pilotOrg}'),('${stranger}','admin','${otherOrg}');`)

        // Members cannot manage members, and nobody can write the table directly.
        await asUser(db, colleague)
        await assert.rejects(db.query("SELECT public.add_org_member('new.person@example.test')"), /Only an administrator/)
        await assert.rejects(db.query("SELECT public.set_org_member_role($1,'admin')", [colleague]), /Only an administrator/)
        await assert.rejects(db.query('SELECT public.remove_org_member($1)', [owner]), /Only an administrator/)
        await asUser(db, admin)
        await assert.rejects(db.query("INSERT INTO public.eventra_members(user_id,role,organization_id) VALUES($1,'admin',$2)", [newcomer, pilotOrg]), /permission denied/)
        await assert.rejects(db.query("UPDATE public.eventra_members SET role='member'"), /permission denied/)

        // Adding needs a real, confirmed account that is not in use elsewhere.
        await assert.rejects(db.query("SELECT public.add_org_member('nobody@example.test')"), /sign up first/)
        await assert.rejects(db.query("SELECT public.add_org_member('not an email')"), /full email address/)
        await assert.rejects(db.query("SELECT public.add_org_member('unconfirmed@example.test')"), /not confirmed its email/)
        await assert.rejects(db.query("SELECT public.add_org_member('stranger3@example.test')"), /already in use/)
        await assert.rejects(db.query("SELECT public.add_org_member('owner@example.test')"), /already a member/)
        await assert.rejects(db.query("SELECT public.add_org_member('new.person@example.test','owner')"), /member or admin/)
        await assert.rejects(db.query("SELECT public.add_org_member('new.person@example.test','member',$1)", [stranger]), /same company/)
        // Email case and spaces do not matter; the supervisor is set in the same step.
        assert.equal((await db.query<{ id: string }>("SELECT public.add_org_member('  NEW.person@example.TEST ','member',$1) AS id", [owner])).rows[0].id, newcomer)
        assert.deepEqual((await members()).find((m) => m.user_id === newcomer), { user_id: newcomer, role: 'member', supervisor_user_id: owner })
        await asUser(db, newcomer)
        assert.equal((await db.query<{ ok: boolean }>('SELECT public.is_eventra_member() AS ok')).rows[0].ok, true)
        assert.equal((await db.query<{ org: string }>('SELECT public.current_org_id() AS org')).rows[0].org, pilotOrg)

        // Roles: only in the same company, and never down to zero administrators.
        await asUser(db, admin)
        await assert.rejects(db.query("SELECT public.set_org_member_role($1,'member')", [stranger]), /Member not found/)
        await assert.rejects(db.query("SELECT public.set_org_member_role($1,'member')", [admin]), /at least one administrator/)
        await db.query("SELECT public.set_org_member_role($1,'admin')", [newcomer])
        await db.query("SELECT public.set_org_member_role($1,'member')", [admin])
        await assert.rejects(db.query("SELECT public.set_org_member_role($1,'admin')", [admin]), /Only an administrator/)
        await asUser(db, newcomer)
        await db.query("SELECT public.set_org_member_role($1,'admin')", [admin])

        // Removing: not yourself, not another company; the payer and supervisor links are cleared.
        await db.query('UPDATE public.organizations SET payer_user_id=$1', [owner])
        await assert.rejects(db.query('SELECT public.remove_org_member($1)', [newcomer]), /cannot remove yourself/)
        await assert.rejects(db.query('SELECT public.remove_org_member($1)', [stranger]), /Member not found/)
        await db.query('SELECT public.remove_org_member($1)', [owner])
        assert.equal((await members()).some((m) => m.user_id === owner), false)
        assert.equal((await members()).find((m) => m.user_id === newcomer)?.supervisor_user_id, null)
        assert.equal((await db.query<{ payer_user_id: string | null }>('SELECT payer_user_id FROM public.organizations')).rows[0].payer_user_id, null)
        // The removed person loses access; what they created stays.
        await asUser(db, owner)
        assert.equal((await db.query<{ ok: boolean }>('SELECT public.is_eventra_member() AS ok')).rows[0].ok, false)
        assert.equal((await db.query('SELECT * FROM public.events')).rows.length, 0)
        await asUser(db, admin)
        assert.equal((await db.query('SELECT * FROM public.events WHERE id=$1', [event])).rows.length, 1)
        // They can be added back, without their old settings.
        await db.query("SELECT public.add_org_member('owner@example.test')")
        assert.deepEqual((await members()).find((m) => m.user_id === owner), { user_id: owner, role: 'member', supervisor_user_id: null })

        // The other company is untouched throughout.
        await asUser(db, stranger)
        assert.deepEqual(await members(), [{ user_id: stranger, role: 'admin', supervisor_user_id: null }])
    } finally { await db.close() }
})

test('how the company takes part stays the same on the event and on its participation record', async () => {
    const db = await database()
    const engagement = async (id: string) => (await db.query<{ engagement_type: string | null }>('SELECT engagement_type FROM public.events WHERE id=$1', [id])).rows[0].engagement_type
    const part = async (id: string) => (await db.query<{ participation_type: string; owner_id: string | null; owner_names: string | null }>('SELECT participation_type, owner_id, owner_names FROM public.company_participations WHERE id=$1', [id])).rows[0]
    const newEvent = async (name: string, eng: string | null) => (await db.query<{ id: string }>("INSERT INTO public.events(name,event_type,owner_id,engagement_type) VALUES($1,'Summit',$2,$3) RETURNING id", [name, owner, eng])).rows[0].id
    try {
        await asUser(db, owner)
        const series = (await db.query<{ id: string }>("INSERT INTO public.event_series(name) VALUES('Ai4') RETURNING id")).rows[0].id
        const edition = async (year: number, legacy: string | null = null) => (await db.query<{ id: string }>('INSERT INTO public.event_editions(series_id,name,year,legacy_event_id) VALUES($1,$2,$3,$4) RETURNING id', [series, `Ai4 ${year}`, year, legacy])).rows[0].id

        // Linked through event_id. A new "watching" record takes the event's existing choice, with an owner.
        const e1 = await newEvent('Ai4 2027', 'Attend')
        const p1 = (await db.query<{ id: string }>("INSERT INTO public.company_participations(edition_id,participation_type,event_id) VALUES($1,'watching',$2) RETURNING id", [await edition(2027), e1])).rows[0].id
        assert.deepEqual(await part(p1), { participation_type: 'attendee', owner_id: owner, owner_names: null })
        assert.equal(await engagement(e1), 'Attend')

        // Participation -> event, for every type.
        for (const [type, shown] of [['sponsor', 'Sponsor'], ['exhibitor', 'Exhibit'], ['speaker', 'Speaking'], ['attendee', 'Attend'], ['watching', 'Follow'], ['declined', 'Follow'], ['withdrawn', 'Follow'], ['not_pursued', 'Follow']]) {
            await db.query('UPDATE public.company_participations SET participation_type=$1 WHERE id=$2', [type, p1])
            assert.equal(await engagement(e1), shown, type)
        }
        // "Follow" on the event never reopens a decision not to go; a real change does.
        assert.equal((await part(p1)).participation_type, 'not_pursued')
        await db.query("UPDATE public.events SET name='Ai4 2027 (renamed)', engagement_type='Follow' WHERE id=$1", [e1])
        assert.equal((await part(p1)).participation_type, 'not_pursued')
        // Event -> participation, by a colleague who does not own the event.
        await asUser(db, colleague)
        for (const [shown, type] of [['Sponsor', 'sponsor'], ['Exhibit', 'exhibitor'], ['Speaking', 'speaker'], ['Attend', 'attendee'], ['Follow', 'watching']]) {
            await db.query('UPDATE public.events SET engagement_type=$1 WHERE id=$2', [shown, e1])
            assert.equal((await part(p1)).participation_type, type, shown)
        }
        // Clearing the engagement leaves the record as it is.
        await db.query('UPDATE public.events SET engagement_type=NULL WHERE id=$1', [e1])
        assert.equal((await part(p1)).participation_type, 'watching')

        // Linked through the edition's legacy_event_id, with no owner on the record yet.
        await asUser(db, owner)
        const e2 = await newEvent('Ai4 2026', null)
        const p2 = (await db.query<{ id: string }>("INSERT INTO public.company_participations(edition_id,participation_type) VALUES($1,'watching') RETURNING id", [await edition(2026, e2)])).rows[0].id
        // Being in the library does not label an unmarked event "Follow"...
        assert.equal(await engagement(e2), null)
        // ...but a decision on either side reaches the other; the person who decided becomes the owner.
        await asUser(db, colleague)
        await db.query("UPDATE public.events SET engagement_type='Exhibit' WHERE id=$1", [e2])
        assert.deepEqual(await part(p2), { participation_type: 'exhibitor', owner_id: colleague, owner_names: null })
        await db.query("UPDATE public.company_participations SET participation_type='sponsor' WHERE id=$1", [p2])
        assert.equal(await engagement(e2), 'Sponsor')

        // With no session, taking part is recorded as not assigned rather than failing.
        await db.exec("RESET ROLE; SELECT set_config('request.jwt.claim.sub','',false)")
        const e3 = await newEvent('Ai4 2025', null)
        const p3 = (await db.query<{ id: string }>("INSERT INTO public.company_participations(edition_id,participation_type) VALUES($1,'watching') RETURNING id", [await edition(2025, e3)])).rows[0].id
        await db.query("UPDATE public.events SET engagement_type='Attend' WHERE id=$1", [e3])
        assert.deepEqual(await part(p3), { participation_type: 'attendee', owner_id: null, owner_names: 'Not assigned' })

        // An existing record that gets linked to an event later: a decided record wins, a watching one adopts the event's.
        const e4 = await newEvent('Ai4 2024', 'Attend')
        const p4 = (await db.query<{ id: string }>("INSERT INTO public.company_participations(edition_id,participation_type,owner_names) VALUES($1,'sponsor','Owner') RETURNING id", [await edition(2024)])).rows[0].id
        await db.query('UPDATE public.company_participations SET event_id=$1 WHERE id=$2', [e4, p4])
        assert.equal(await engagement(e4), 'Sponsor')
        const e5 = await newEvent('Ai4 2023', 'Speaking')
        const p5 = (await db.query<{ id: string }>("INSERT INTO public.company_participations(edition_id,participation_type) VALUES($1,'watching') RETURNING id", [await edition(2023)])).rows[0].id
        await db.query('UPDATE public.company_participations SET event_id=$1 WHERE id=$2', [e5, p5])
        assert.equal((await part(p5)).participation_type, 'speaker')
        assert.equal(await engagement(e5), 'Speaking')

        // The one-time alignment: the record wins, unmarked events are left alone, and it reports what changed.
        await db.exec(`SET session_replication_role = replica;
            UPDATE public.events SET engagement_type='Attend' WHERE id='${e4}';
            UPDATE public.events SET engagement_type=NULL WHERE id='${e5}';
            UPDATE public.events SET engagement_type='Follow' WHERE id='${e1}';
            UPDATE public.company_participations SET participation_type='declined' WHERE id='${p1}';
            SET session_replication_role = DEFAULT;`)
        assert.equal((await db.query<{ n: number }>('SELECT public.align_event_engagement() AS n')).rows[0].n, 1)
        assert.deepEqual([await engagement(e4), await engagement(e5), await engagement(e1)], ['Sponsor', null, 'Follow'])
        assert.equal((await db.query<{ n: number }>('SELECT public.align_event_engagement() AS n')).rows[0].n, 0)
        await asUser(db, owner)
        await assert.rejects(db.query('SELECT public.align_event_engagement()'), /permission denied/)
    } finally { await db.close() }
})

test('an event added to the library keeps how the company already takes part', async () => {
    const db = await database()
    const result = JSON.stringify({ search: { name: 'HLTH 2028', sources: [{ kind: 'official_edition', url: 'https://www.hlth.com/2028' }], resolved: { organizer: { value: 'HLTH Inc.', status: 'verified', evidence: [] }, series: { value: null, status: 'unknown', evidence: [] } } } })
    try {
        await asUser(db, colleague)
        const created = (await db.query<{ id: string }>("INSERT INTO public.events(name,event_type,owner_id,start_date,end_date,engagement_type,metadata) VALUES('HLTH 2028','Summit',$1,'2028-10-15','2028-10-17','Exhibit',$2) RETURNING id", [colleague, result])).rows[0].id
        const row = (await db.query<{ participation_type: string; owner_id: string; engagement_type: string }>('SELECT p.participation_type, p.owner_id, e.engagement_type FROM public.company_participations p JOIN public.events e ON e.id = p.event_id WHERE e.id=$1', [created])).rows[0]
        assert.deepEqual(row, { participation_type: 'exhibitor', owner_id: colleague, engagement_type: 'Exhibit' })
        // An event with nothing marked is on the list as watching, and stays unmarked.
        const plain = (await db.query<{ id: string }>("INSERT INTO public.events(name,event_type,owner_id,start_date,metadata) VALUES('HLTH 2029','Summit',$1,'2029-10-15',$2) RETURNING id", [colleague, result.replace('2028', '2029')])).rows[0].id
        assert.deepEqual((await db.query<{ participation_type: string; engagement_type: string | null }>('SELECT p.participation_type, e.engagement_type FROM public.company_participations p JOIN public.events e ON e.id = p.event_id WHERE e.id=$1', [plain])).rows[0], { participation_type: 'watching', engagement_type: null })
    } finally { await db.close() }
})

test('history import: administrators only, all or nothing, never overwrites, and can be undone', async () => {
    const db = await database()
    const pilotOrg = '7d0c3a52-5b8e-4c3e-9f1a-0a5e1c000001'
    const count = async (table: string) => Number((await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM public.${table}`)).rows[0].n)
    try {
        await db.exec(`RESET ROLE; UPDATE public.eventra_members SET role='admin' WHERE user_id='${owner}'; UPDATE public.eventra_members SET role='member' WHERE user_id='${colleague}';`)
        await asUser(db, owner)
        const series = (await db.query<{ id: string }>("INSERT INTO public.event_series(name) VALUES('Ai4') RETURNING id")).rows[0].id
        const edition = (await db.query<{ id: string }>("INSERT INTO public.event_editions(series_id,name,year) VALUES($1,'Ai4 2025',2025) RETURNING id", [series])).rows[0].id
        const participation = (await db.query<{ id: string }>("INSERT INTO public.company_participations(edition_id,participation_type,owner_names) VALUES($1,'attendee','Owner') RETURNING id", [edition])).rows[0].id
        await db.query("INSERT INTO public.participation_costs(participation_id,item,amount,currency) VALUES($1,'Booth fee',12000,'USD')", [participation])
        await db.query("INSERT INTO public.participation_costs(participation_id,item,amount,currency,is_demo) VALUES($1,'Demo cost',1,'USD',true)", [participation])
        await db.query("INSERT INTO public.participation_attendees(participation_id,name,is_demo) VALUES($1,'Alex (demo)',true)", [participation])
        await db.query("INSERT INTO public.participation_reviews(participation_id,organization_id,rating,summary) VALUES($1,$2,4,'Kept')", [participation, pilotOrg])

        const items = [
            {
                edition_id: edition, participation_type: 'exhibitor', set_type: true, stage: 'completed', owner_names: 'Someone else',
                costs: [{ item: ' booth FEE ', amount: 12000, currency: 'USD', notes: 'row 2' }, { item: 'Shipping', amount: 850.5, currency: 'USD', notes: 'row 2' }],
                attendees: [{ name: 'Ana Li', role: 'attendee', status: 'attended', stay: { hotel_name: 'Venetian', check_in: '2025-08-10', check_out: '2025-08-13', total_minor: 90000, currency: 'USD' } }, { name: 'Bo Chen', status: 'attended' }],
                review: { rating: 2, leads_captured: 40, summary: 'From the file' },
            },
            {
                new_edition: { series_id: series, name: 'Ai4 2024', year: 2024, start_date: '2024-08-12', end_date: '2024-08-14', city: 'Las Vegas' },
                participation_type: 'attendee', owner_names: 'Ana Li', costs: [{ item: 'Tickets', amount: 1500, currency: 'USD' }], attendees: [],
            },
            {
                new_edition: { series_name: 'HLTH', name: 'HLTH 2024', year: 2024 },
                participation_type: 'watching', costs: [], attendees: [],
            },
        ]

        await asUser(db, colleague)
        await assert.rejects(db.query('SELECT public.apply_history_import($1,$2)', ['tracker.xlsx', JSON.stringify(items)]), /Only an administrator/)
        await asUser(db, outsider)
        await assert.rejects(db.query('SELECT public.apply_history_import($1,$2)', ['tracker.xlsx', JSON.stringify(items)]), /Only an administrator/)

        // One bad row leaves nothing behind, not even the import record or a new library entry.
        await asUser(db, owner)
        const broken = [...items, { new_edition: { series_name: 'Broken', name: 'Broken 2024', year: 2024 }, costs: [], attendees: [] }]
        await assert.rejects(db.query('SELECT public.apply_history_import($1,$2)', ['tracker.xlsx', JSON.stringify(broken)]), /how the company took part/)
        assert.equal(await count('history_imports'), 0)
        assert.equal(await count('participation_costs'), 2)
        assert.equal((await db.query("SELECT 1 FROM public.event_series WHERE name IN ('HLTH','Broken')")).rows.length, 0)

        const result = (await db.query<{ r: any }>('SELECT public.apply_history_import($1,$2) AS r', ['tracker.xlsx', JSON.stringify(items)])).rows[0].r
        assert.deepEqual({ events: result.events, participations: result.participations, costs: result.costs, people: result.people, stays: result.stays, reviews: result.reviews, skipped: result.skipped },
            { events: 3, participations: 2, costs: 2, people: 2, stays: 1, reviews: 1, skipped: 1 })
        assert.equal(result.created_editions.length, 2)
        assert.equal(result.created_series.length, 1)

        // The existing cost was not doubled, the placeholders are gone, and the recorded review kept its own values.
        assert.deepEqual((await db.query<{ item: string }>('SELECT item FROM public.participation_costs WHERE participation_id=$1 ORDER BY item', [participation])).rows.map((r) => r.item), ['Booth fee', 'Shipping'])
        assert.deepEqual((await db.query<{ name: string; organization_id: string; created_by: string }>('SELECT name, organization_id, created_by FROM public.participation_attendees WHERE participation_id=$1 ORDER BY name', [participation])).rows,
            [{ name: 'Ana Li', organization_id: pilotOrg, created_by: owner }, { name: 'Bo Chen', organization_id: pilotOrg, created_by: owner }])
        assert.deepEqual((await db.query('SELECT rating, leads_captured, summary FROM public.participation_reviews WHERE participation_id=$1', [participation])).rows[0], { rating: 4, leads_captured: 40, summary: 'Kept' })
        assert.deepEqual((await db.query('SELECT participation_type, owner_names FROM public.company_participations WHERE id=$1', [participation])).rows[0], { participation_type: 'exhibitor', owner_names: 'Owner' })
        assert.deepEqual((await db.query("SELECT year, status, date_precision, city FROM public.event_editions WHERE name='Ai4 2024'")).rows[0], { year: 2024, status: 'completed', date_precision: 'exact', city: 'Las Vegas' })

        // Importing the same file again adds nothing.
        const again = (await db.query<{ r: any }>('SELECT public.apply_history_import($1,$2) AS r', ['tracker.xlsx', JSON.stringify(items)])).rows[0].r
        assert.deepEqual({ costs: again.costs, people: again.people, stays: again.stays, participations: again.participations, editions: again.created_editions.length }, { costs: 0, people: 0, stays: 0, participations: 0, editions: 0 })

        // Members see the record of imports but cannot write it or undo one.
        await asUser(db, colleague)
        assert.equal((await db.query('SELECT 1 FROM public.history_imports')).rows.length, 2)
        await assert.rejects(db.query("INSERT INTO public.history_imports(organization_id,file_name) VALUES($1,'x')", [pilotOrg]), /permission denied/)
        await assert.rejects(db.query('SELECT public.undo_history_import($1)', [result.import_id]), /Only an administrator/)
        await asUser(db, outsider)
        assert.equal((await db.query('SELECT 1 FROM public.history_imports')).rows.length, 0)

        await asUser(db, owner)
        const undone = (await db.query<{ r: any }>('SELECT public.undo_history_import($1) AS r', [result.import_id])).rows[0].r
        assert.deepEqual(undone, { costs: 2, people: 2, stays: 1, reviews: 0, participations: 2, editions: 2 })
        assert.deepEqual((await db.query<{ item: string }>('SELECT item FROM public.participation_costs ORDER BY item')).rows.map((r) => r.item), ['Booth fee'])
        assert.equal(await count('participation_attendees'), 0)
        assert.equal((await db.query("SELECT 1 FROM public.event_series WHERE name='HLTH'")).rows.length, 0)
        assert.equal((await db.query("SELECT 1 FROM public.event_editions WHERE name='Ai4 2025'")).rows.length, 1)
        await assert.rejects(db.query('SELECT public.undo_history_import($1)', [result.import_id]), /already undone/)
    } finally { await db.close() }
})
