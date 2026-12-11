BEGIN;

-- Bulk import of a company's own event history from a tracker spreadsheet.
-- The browser reads the file, an administrator reviews what was understood, and
-- one call writes everything or nothing. Each import is recorded so the rows it
-- added can be told apart and removed again.

CREATE TABLE public.history_imports (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    file_name text NOT NULL CHECK (length(trim(file_name)) BETWEEN 1 AND 300),
    -- Counts of what was added, and the library entries created for it.
    summary jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(summary) = 'object'),
    created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    undone_at timestamptz,
    undone_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);
CREATE INDEX history_imports_org ON public.history_imports (organization_id, created_at DESC);

ALTER TABLE public.history_imports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.history_imports FROM anon, authenticated;
-- Read only: rows are written by the two functions below.
GRANT SELECT ON public.history_imports TO authenticated;
GRANT ALL ON public.history_imports TO service_role;
CREATE POLICY org_read ON public.history_imports FOR SELECT TO authenticated USING (organization_id = public.current_org_id());

ALTER TABLE public.company_participations ADD COLUMN import_id uuid REFERENCES public.history_imports(id) ON DELETE SET NULL;
ALTER TABLE public.participation_costs ADD COLUMN import_id uuid REFERENCES public.history_imports(id) ON DELETE SET NULL;
ALTER TABLE public.participation_attendees ADD COLUMN import_id uuid REFERENCES public.history_imports(id) ON DELETE SET NULL;
ALTER TABLE public.attendee_stays ADD COLUMN import_id uuid REFERENCES public.history_imports(id) ON DELETE SET NULL;
ALTER TABLE public.participation_reviews ADD COLUMN import_id uuid REFERENCES public.history_imports(id) ON DELETE SET NULL;
CREATE INDEX company_participations_import ON public.company_participations (import_id) WHERE import_id IS NOT NULL;
CREATE INDEX participation_costs_import ON public.participation_costs (import_id) WHERE import_id IS NOT NULL;
CREATE INDEX participation_attendees_import ON public.participation_attendees (import_id) WHERE import_id IS NOT NULL;
CREATE INDEX attendee_stays_import ON public.attendee_stays (import_id) WHERE import_id IS NOT NULL;
CREATE INDEX participation_reviews_import ON public.participation_reviews (import_id) WHERE import_id IS NOT NULL;

-- p_items is a list of events, one per event and year:
--   edition_id            the library edition, or
--   new_edition           {series_id | series_name, name, year, start_date, end_date, city, country}
--   participation_type    used for a new record; for an existing one only with set_type = true
--   stage, owner_names, package_name, booth_number
--   costs      [{item, amount, currency, vendor, notes}]
--   attendees  [{name, role, status, notes, stay: {hotel_name, check_in, check_out, total_minor, currency, notes}}]
--   review     {rating, go_again, leads_captured, meetings_held, pipeline_minor, currency, went_well, to_improve, summary}
--
-- Rules: nothing already recorded is overwritten. A cost, person or stay that is
-- already there is skipped; an existing review only has its empty fields filled.
-- Placeholder (demo) rows on an event are removed when real rows arrive for it.
CREATE FUNCTION public.apply_history_import(p_file_name text, p_items jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    org uuid := public.current_org_id();
    imp uuid;
    entry jsonb;
    sub jsonb;
    ne jsonb;
    st jsonb;
    rv jsonb;
    ed uuid;
    ser uuid;
    part uuid;
    att uuid;
    sd date;
    nd date;
    yr integer;
    new_series uuid[] := '{}';
    new_editions uuid[] := '{}';
    n_events integer := 0;
    n_participations integer := 0;
    n_costs integer := 0;
    n_people integer := 0;
    n_stays integer := 0;
    n_reviews integer := 0;
    n_skipped integer := 0;
    result jsonb;
BEGIN
    IF org IS NULL OR NOT public.is_org_admin(org) THEN
        RAISE EXCEPTION 'Only an administrator can import history' USING ERRCODE = '42501';
    END IF;
    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'There is nothing to import' USING ERRCODE = '22023';
    END IF;
    IF jsonb_array_length(p_items) > 500 THEN
        RAISE EXCEPTION 'Import at most 500 events at a time' USING ERRCODE = '22023';
    END IF;
    IF p_file_name IS NULL OR trim(p_file_name) = '' THEN
        RAISE EXCEPTION 'The file name is missing' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.history_imports (organization_id, file_name, created_by)
    VALUES (org, left(trim(p_file_name), 300), auth.uid()) RETURNING id INTO imp;

    FOR entry IN SELECT value FROM jsonb_array_elements(p_items) LOOP
        ed := NULLIF(entry->>'edition_id', '')::uuid;
        IF ed IS NOT NULL THEN
            IF NOT EXISTS (SELECT 1 FROM public.event_editions WHERE id = ed) THEN
                RAISE EXCEPTION 'An event in this import is no longer in the library. Reload and try again.' USING ERRCODE = 'P0002';
            END IF;
        ELSE
            ne := entry->'new_edition';
            IF ne IS NULL OR jsonb_typeof(ne) <> 'object' OR NULLIF(trim(ne->>'name'), '') IS NULL OR NULLIF(ne->>'year', '') IS NULL THEN
                RAISE EXCEPTION 'Every event needs a library entry, or a name and year to create one' USING ERRCODE = '22023';
            END IF;
            yr := (ne->>'year')::integer;
            ser := NULLIF(ne->>'series_id', '')::uuid;
            IF ser IS NOT NULL THEN
                IF NOT EXISTS (SELECT 1 FROM public.event_series WHERE id = ser) THEN
                    RAISE EXCEPTION 'An event in this import is no longer in the library. Reload and try again.' USING ERRCODE = 'P0002';
                END IF;
            ELSE
                IF NULLIF(trim(ne->>'series_name'), '') IS NULL THEN
                    RAISE EXCEPTION 'A new event needs a name' USING ERRCODE = '22023';
                END IF;
                SELECT id INTO ser FROM public.event_series WHERE lower(trim(name)) = lower(trim(ne->>'series_name')) ORDER BY created_at LIMIT 1;
                IF ser IS NULL THEN
                    INSERT INTO public.event_series (name) VALUES (trim(ne->>'series_name')) RETURNING id INTO ser;
                    new_series := new_series || ser;
                END IF;
            END IF;
            SELECT id INTO ed FROM public.event_editions WHERE series_id = ser AND lower(trim(name)) = lower(trim(ne->>'name')) LIMIT 1;
            IF ed IS NULL THEN
                sd := NULLIF(ne->>'start_date', '')::date;
                nd := NULLIF(ne->>'end_date', '')::date;
                IF sd IS NULL OR nd < sd THEN nd := NULL; END IF;
                INSERT INTO public.event_editions (series_id, name, year, start_date, end_date, date_precision, city, country, status)
                VALUES (ser, trim(ne->>'name'), yr, sd, nd,
                    CASE WHEN sd IS NULL THEN 'tba' ELSE 'exact' END,
                    NULLIF(trim(ne->>'city'), ''), NULLIF(trim(ne->>'country'), ''),
                    CASE WHEN COALESCE(nd, sd) < current_date OR (sd IS NULL AND yr < EXTRACT(YEAR FROM current_date)) THEN 'completed'
                         WHEN sd IS NULL THEN 'tba' ELSE 'announced' END)
                RETURNING id INTO ed;
                new_editions := new_editions || ed;
            END IF;
        END IF;

        part := NULL;
        SELECT id INTO part FROM public.company_participations WHERE edition_id = ed;
        IF part IS NULL THEN
            IF NULLIF(entry->>'participation_type', '') IS NULL THEN
                RAISE EXCEPTION 'Say how the company took part in every new event' USING ERRCODE = '22023';
            END IF;
            INSERT INTO public.company_participations (edition_id, participation_type, stage, owner_names, package_name, booth_number, import_id)
            VALUES (ed, entry->>'participation_type', COALESCE(NULLIF(entry->>'stage', ''), 'initial'),
                NULLIF(trim(entry->>'owner_names'), ''), NULLIF(trim(entry->>'package_name'), ''), NULLIF(trim(entry->>'booth_number'), ''), imp)
            RETURNING id INTO part;
            n_participations := n_participations + 1;
        ELSE
            UPDATE public.company_participations SET
                participation_type = CASE WHEN COALESCE((entry->>'set_type')::boolean, false) AND NULLIF(entry->>'participation_type', '') IS NOT NULL
                    THEN entry->>'participation_type' ELSE participation_type END,
                owner_names = CASE WHEN owner_id IS NULL AND owner_names IS NULL THEN NULLIF(trim(entry->>'owner_names'), '') ELSE owner_names END,
                package_name = COALESCE(package_name, NULLIF(trim(entry->>'package_name'), '')),
                booth_number = COALESCE(booth_number, NULLIF(trim(entry->>'booth_number'), ''))
            WHERE id = part;
        END IF;
        n_events := n_events + 1;

        rv := entry->'review';
        IF rv IS NOT NULL AND jsonb_typeof(rv) <> 'object' THEN rv := NULL; END IF;

        -- Real rows replace the placeholders shown before any history was entered.
        IF jsonb_array_length(COALESCE(entry->'costs', '[]'::jsonb)) + jsonb_array_length(COALESCE(entry->'attendees', '[]'::jsonb)) > 0 OR rv IS NOT NULL THEN
            DELETE FROM public.participation_costs WHERE participation_id = part AND is_demo;
            DELETE FROM public.participation_attendees WHERE participation_id = part AND organization_id = org AND is_demo;
            DELETE FROM public.participation_reviews WHERE participation_id = part AND organization_id = org AND is_demo;
        END IF;

        FOR sub IN SELECT value FROM jsonb_array_elements(COALESCE(entry->'costs', '[]'::jsonb)) LOOP
            IF EXISTS (SELECT 1 FROM public.participation_costs c WHERE c.participation_id = part
                    AND lower(trim(c.item)) = lower(trim(sub->>'item'))
                    AND c.amount = round((sub->>'amount')::numeric, 2) AND c.currency = sub->>'currency') THEN
                n_skipped := n_skipped + 1;
                CONTINUE;
            END IF;
            INSERT INTO public.participation_costs (participation_id, item, amount, currency, vendor, payment_status, notes, import_id)
            VALUES (part, trim(sub->>'item'), round((sub->>'amount')::numeric, 2), sub->>'currency',
                NULLIF(trim(sub->>'vendor'), ''), 'unknown', NULLIF(trim(sub->>'notes'), ''), imp);
            n_costs := n_costs + 1;
        END LOOP;

        FOR sub IN SELECT value FROM jsonb_array_elements(COALESCE(entry->'attendees', '[]'::jsonb)) LOOP
            att := NULL;
            SELECT a.id INTO att FROM public.participation_attendees a
             WHERE a.participation_id = part AND a.organization_id = org AND lower(trim(a.name)) = lower(trim(sub->>'name'));
            IF att IS NULL THEN
                INSERT INTO public.participation_attendees (organization_id, participation_id, name, role, status, notes, import_id)
                VALUES (org, part, trim(sub->>'name'), COALESCE(NULLIF(sub->>'role', ''), 'attendee'),
                    COALESCE(NULLIF(sub->>'status', ''), 'planned'), NULLIF(trim(sub->>'notes'), ''), imp)
                RETURNING id INTO att;
                n_people := n_people + 1;
            ELSE
                n_skipped := n_skipped + 1;
            END IF;
            st := sub->'stay';
            IF st IS NOT NULL AND jsonb_typeof(st) = 'object' THEN
                IF EXISTS (SELECT 1 FROM public.attendee_stays s WHERE s.attendee_id = att
                        AND lower(trim(s.hotel_name)) = lower(trim(st->>'hotel_name'))
                        AND s.check_in IS NOT DISTINCT FROM NULLIF(st->>'check_in', '')::date) THEN
                    n_skipped := n_skipped + 1;
                ELSE
                    INSERT INTO public.attendee_stays (organization_id, attendee_id, hotel_name, check_in, check_out, total_minor, currency, notes, import_id)
                    VALUES (org, att, trim(st->>'hotel_name'), NULLIF(st->>'check_in', '')::date, NULLIF(st->>'check_out', '')::date,
                        NULLIF(st->>'total_minor', '')::bigint, COALESCE(NULLIF(st->>'currency', ''), 'USD'), NULLIF(trim(st->>'notes'), ''), imp);
                    n_stays := n_stays + 1;
                END IF;
            END IF;
        END LOOP;

        IF rv IS NOT NULL THEN
            INSERT INTO public.participation_reviews AS r (organization_id, participation_id, rating, go_again, leads_captured, meetings_held,
                pipeline_minor, currency, went_well, to_improve, summary, import_id)
            VALUES (org, part, NULLIF(rv->>'rating', '')::smallint, NULLIF(rv->>'go_again', ''), NULLIF(rv->>'leads_captured', '')::integer,
                NULLIF(rv->>'meetings_held', '')::integer, NULLIF(rv->>'pipeline_minor', '')::bigint, COALESCE(NULLIF(rv->>'currency', ''), 'USD'),
                NULLIF(trim(rv->>'went_well'), ''), NULLIF(trim(rv->>'to_improve'), ''), NULLIF(trim(rv->>'summary'), ''), imp)
            ON CONFLICT (organization_id, participation_id) DO UPDATE SET
                rating = COALESCE(r.rating, EXCLUDED.rating),
                go_again = COALESCE(r.go_again, EXCLUDED.go_again),
                leads_captured = COALESCE(r.leads_captured, EXCLUDED.leads_captured),
                meetings_held = COALESCE(r.meetings_held, EXCLUDED.meetings_held),
                currency = CASE WHEN r.pipeline_minor IS NULL AND EXCLUDED.pipeline_minor IS NOT NULL THEN EXCLUDED.currency ELSE r.currency END,
                pipeline_minor = COALESCE(r.pipeline_minor, EXCLUDED.pipeline_minor),
                went_well = COALESCE(r.went_well, EXCLUDED.went_well),
                to_improve = COALESCE(r.to_improve, EXCLUDED.to_improve),
                summary = COALESCE(r.summary, EXCLUDED.summary);
            n_reviews := n_reviews + 1;
        END IF;
    END LOOP;

    result := jsonb_build_object('events', n_events, 'participations', n_participations, 'costs', n_costs, 'people', n_people,
        'stays', n_stays, 'reviews', n_reviews, 'skipped', n_skipped,
        'created_series', to_jsonb(new_series), 'created_editions', to_jsonb(new_editions));
    UPDATE public.history_imports SET summary = result WHERE id = imp;
    RETURN result || jsonb_build_object('import_id', imp);
END $$;

-- Removes what an import added: its costs, people (with their stays) and
-- reviews, then the participation records and library entries it created that
-- are left with nothing on them. Values it filled into an existing review, and
-- a participation type it changed, stay as they are.
CREATE FUNCTION public.undo_history_import(p_import uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    org uuid := public.current_org_id();
    imp public.history_imports%ROWTYPE;
    n_costs integer;
    n_people integer;
    n_stays integer;
    n_reviews integer;
    n_participations integer;
    n_editions integer;
BEGIN
    IF org IS NULL OR NOT public.is_org_admin(org) THEN
        RAISE EXCEPTION 'Only an administrator can undo an import' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO imp FROM public.history_imports WHERE id = p_import AND organization_id = org FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Import not found' USING ERRCODE = 'P0002'; END IF;
    IF imp.undone_at IS NOT NULL THEN RAISE EXCEPTION 'This import was already undone' USING ERRCODE = 'P0001'; END IF;

    SELECT count(*) INTO n_stays FROM public.attendee_stays WHERE import_id = p_import;
    DELETE FROM public.attendee_stays WHERE import_id = p_import;
    DELETE FROM public.participation_attendees WHERE import_id = p_import;
    GET DIAGNOSTICS n_people = ROW_COUNT;
    DELETE FROM public.participation_costs WHERE import_id = p_import;
    GET DIAGNOSTICS n_costs = ROW_COUNT;
    DELETE FROM public.participation_reviews WHERE import_id = p_import;
    GET DIAGNOSTICS n_reviews = ROW_COUNT;

    DELETE FROM public.company_participations p WHERE p.import_id = p_import AND p.event_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM public.participation_costs c WHERE c.participation_id = p.id)
        AND NOT EXISTS (SELECT 1 FROM public.participation_attendees a WHERE a.participation_id = p.id)
        AND NOT EXISTS (SELECT 1 FROM public.participation_reviews r WHERE r.participation_id = p.id);
    GET DIAGNOSTICS n_participations = ROW_COUNT;

    -- Library entries the import created, when nobody has used or changed them since.
    DELETE FROM public.event_editions e
     WHERE e.id IN (SELECT value::uuid FROM jsonb_array_elements_text(COALESCE(imp.summary->'created_editions', '[]'::jsonb)))
       AND e.updated_at = e.created_at AND e.legacy_event_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM public.company_participations p WHERE p.edition_id = e.id);
    GET DIAGNOSTICS n_editions = ROW_COUNT;
    DELETE FROM public.event_series s
     WHERE s.id IN (SELECT value::uuid FROM jsonb_array_elements_text(COALESCE(imp.summary->'created_series', '[]'::jsonb)))
       AND s.updated_at = s.created_at
       AND NOT EXISTS (SELECT 1 FROM public.event_editions e WHERE e.series_id = s.id);

    UPDATE public.history_imports SET undone_at = now(), undone_by = auth.uid() WHERE id = p_import;
    RETURN jsonb_build_object('costs', n_costs, 'people', n_people, 'stays', n_stays, 'reviews', n_reviews,
        'participations', n_participations, 'editions', n_editions);
END $$;

REVOKE ALL ON FUNCTION public.apply_history_import(text, jsonb), public.undo_history_import(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_history_import(text, jsonb), public.undo_history_import(uuid) TO authenticated;

COMMIT;
