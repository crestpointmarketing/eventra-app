BEGIN;

-- Events created from Discover (events.metadata.search holds the verified search
-- result) now land in the Eventra Library too: the matching series and edition are
-- found or created, and the company's participation links the edition to the event.
-- Matching, in order: the search keys; the official website's host; the series name
-- with the same (or no) organizer. An edition is the series' edition for that year.
-- Linking never blocks creating the event: any failure is reported as a warning.

CREATE FUNCTION public.host_of(url text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
    SELECT nullif(lower(substring(url FROM '^[a-zA-Z]+://(?:www\.)?([^/:?#]+)')), '')
$$;

CREATE FUNCTION public.link_event_to_library(p_event uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    e public.events;
    s jsonb;
    r jsonb;
    official text;
    host text;
    series_name text;
    v_org text;
    yr integer;
    ser uuid;
    ed uuid;
    linked uuid;
    v_city text;
    v_country text;
    v_mode text;
    src uuid;
    verified constant text[] := ARRAY['verified', 'user_confirmed'];
BEGIN
    SELECT * INTO e FROM public.events WHERE id = p_event;
    IF NOT FOUND OR e.deleted_at IS NOT NULL THEN RETURN NULL; END IF;
    -- Members may link their team's events; the trigger runs as the creator.
    IF auth.uid() IS NOT NULL AND NOT public.is_eventra_member() THEN RAISE EXCEPTION 'Membership required' USING ERRCODE = '42501'; END IF;

    SELECT edition_id INTO linked FROM public.company_participations WHERE event_id = e.id;
    IF linked IS NOT NULL THEN RETURN linked; END IF;
    SELECT id INTO linked FROM public.event_editions WHERE legacy_event_id = e.id;
    IF linked IS NOT NULL THEN RETURN linked; END IF;

    s := coalesce(e.metadata->'search', '{}');
    r := coalesce(s->'resolved', '{}');
    official := coalesce(jsonb_path_query_first(s->'sources', '$[*] ? (@.kind == "official_edition").url') #>> '{}', e.website_url, e.url);
    host := public.host_of(official);
    v_org := CASE WHEN r->'organizer'->>'status' = ANY (verified) THEN nullif(trim(r->'organizer'->>'value'), '') END;
    series_name := coalesce(
        CASE WHEN r->'series'->>'status' = ANY (verified) THEN nullif(trim(r->'series'->>'value'), '') END,
        nullif(trim(BOTH ' -–—:,' FROM regexp_replace(regexp_replace(e.name, '\m(19|20)\d{2}\M', '', 'g'), '\s+', ' ', 'g')), ''),
        trim(e.name));
    yr := coalesce(extract(year FROM e.start_date)::integer, nullif(substring(e.name FROM '\m((?:19|20)\d{2})\M'), '')::integer);
    IF yr IS NULL THEN RETURN NULL; END IF;  -- an edition needs its year

    -- Series
    IF s->>'seriesKey' IS NOT NULL THEN SELECT id INTO ser FROM public.event_series WHERE series_key = s->>'seriesKey'; END IF;
    IF ser IS NULL AND host IS NOT NULL THEN
        SELECT id INTO ser FROM public.event_series WHERE public.host_of(website_url) = host ORDER BY created_at LIMIT 1;
        IF ser IS NULL THEN
            SELECT ed2.series_id INTO ser FROM public.event_editions ed2 WHERE public.host_of(ed2.edition_url) = host ORDER BY ed2.created_at LIMIT 1;
        END IF;
    END IF;
    IF ser IS NULL THEN
        SELECT id INTO ser FROM public.event_series
        WHERE (lower(name) = lower(series_name) OR lower(series_name) = ANY (SELECT lower(a) FROM unnest(aliases) a))
          AND (v_org IS NULL OR event_series.organizer IS NULL OR lower(event_series.organizer) = lower(v_org))
        ORDER BY created_at LIMIT 1;
    END IF;
    IF ser IS NULL THEN
        INSERT INTO public.event_series (series_key, name, organizer, website_url, description)
        VALUES (s->>'seriesKey', series_name, v_org,
                CASE WHEN official ~* '^https?://' THEN regexp_replace(official, '^([a-zA-Z]+://[^/]+).*$', '\1/') END,
                CASE WHEN r->'description'->>'status' = ANY (verified) THEN left(r->'description'->>'value', 2000) END)
        RETURNING id INTO ser;
    END IF;

    -- Edition: by key, else the series' edition for that year (if it is not some other event's).
    IF s->>'editionKey' IS NOT NULL THEN SELECT id INTO ed FROM public.event_editions WHERE edition_key = s->>'editionKey'; END IF;
    IF ed IS NULL THEN
        SELECT id INTO ed FROM public.event_editions WHERE series_id = ser AND year = yr ORDER BY created_at LIMIT 1;
    END IF;
    IF ed IS NOT NULL AND (
        EXISTS (SELECT 1 FROM public.event_editions WHERE id = ed AND legacy_event_id IS NOT NULL AND legacy_event_id <> e.id)
        OR EXISTS (SELECT 1 FROM public.company_participations WHERE edition_id = ed AND event_id IS NOT NULL AND event_id <> e.id)) THEN
        -- The edition already belongs to another of the team's events: a duplicate. Leave it unlinked.
        RAISE WARNING 'Event % looks like a duplicate of an event already in the library', e.id;
        RETURN NULL;
    END IF;
    IF ed IS NULL THEN
        v_city := CASE WHEN r->'city'->>'status' = ANY (verified) THEN r->'city'->>'value' END;
        v_country := CASE WHEN r->'country'->>'status' = ANY (verified) THEN r->'country'->>'value' END;
        v_mode := CASE lower(coalesce(r->'attendance'->>'value', '')) WHEN 'in_person' THEN 'in_person' WHEN 'in-person' THEN 'in_person'
                    WHEN 'online' THEN 'online' WHEN 'virtual' THEN 'online' WHEN 'hybrid' THEN 'hybrid' END;
        INSERT INTO public.event_editions (series_id, edition_key, name, year, start_date, end_date, date_precision, status,
                                           city, country, venue, attendance_mode, edition_url, legacy_event_id)
        VALUES (ser, s->>'editionKey',
                CASE WHEN EXISTS (SELECT 1 FROM public.event_editions WHERE series_id = ser AND lower(name) = lower(trim(e.name))) THEN trim(e.name) || ' (' || yr || ')' ELSE trim(e.name) END,
                yr, e.start_date, CASE WHEN e.start_date IS NOT NULL THEN e.end_date END,
                CASE WHEN e.start_date IS NOT NULL THEN 'exact' ELSE 'tba' END,
                CASE WHEN e.start_date IS NOT NULL THEN 'announced' ELSE 'tba' END,
                v_city, v_country, nullif(e.venue, ''), v_mode,
                CASE WHEN official ~* '^https?://' THEN official END, e.id)
        RETURNING id INTO ed;
        -- The verified search evidence becomes the edition's first sourced facts.
        IF official ~* '^https?://' THEN
            INSERT INTO public.sources (source_type, url, title, fetched_at) VALUES ('official_site', official, 'Discover search', now()) RETURNING id INTO src;
            INSERT INTO public.edition_facts (edition_id, field_key, value, source_id, quote)
            SELECT ed, k, r->k->'value', src, left(r->k->'evidence'->0->>'quote', 2000)
            FROM unnest(ARRAY['start_date','end_date','city','country']) k
            WHERE r->k->>'status' = ANY (verified) AND r->k->'value' IS NOT NULL AND r->k->'value' <> 'null'::jsonb;
        END IF;
    ELSE
        UPDATE public.event_editions SET legacy_event_id = e.id WHERE id = ed AND legacy_event_id IS NULL;
    END IF;

    -- The company's participation: the edition is on the team's list; watching until decided.
    INSERT INTO public.company_participations (edition_id, participation_type, event_id, owner_id)
    VALUES (ed, 'watching', e.id, e.owner_id)
    ON CONFLICT (edition_id) DO UPDATE SET event_id = EXCLUDED.event_id WHERE public.company_participations.event_id IS NULL;
    RETURN ed;
END $$;
REVOKE ALL ON FUNCTION public.link_event_to_library(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.link_event_to_library(uuid) TO authenticated, service_role;

CREATE FUNCTION public.link_new_event_to_library() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    BEGIN
        PERFORM public.link_event_to_library(NEW.id);
    EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'Event % was created but could not be added to the library: %', NEW.id, SQLERRM;
    END;
    RETURN NEW;
END $$;
CREATE TRIGGER events_link_library AFTER INSERT ON public.events
    FOR EACH ROW WHEN (NEW.metadata ? 'search') EXECUTE FUNCTION public.link_new_event_to_library();

COMMIT;
