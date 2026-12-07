BEGIN;

ALTER TABLE public.event_editions
    ADD COLUMN crawl_error text,
    ADD COLUMN crawl_lease_until timestamptz,
    -- Hash of each official page as last read for this edition, so unchanged pages are not re-read.
    -- Kept per edition because consecutive editions often share one website.
    ADD COLUMN crawl_pages jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(crawl_pages) = 'object');

-- Which editions the crawler may read. Past editions are never read: an event site shows its
-- newest edition, which must not be credited to an old one.
CREATE FUNCTION public.atlas_crawl_eligible(e public.event_editions, site text) RETURNS boolean
LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT site ~* '^https?://'
       AND e.status IS DISTINCT FROM 'cancelled'
       AND e.status IS DISTINCT FROM 'completed'
       AND CASE e.date_precision
             WHEN 'exact' THEN coalesce(e.end_date, e.start_date, current_date) >= current_date
             WHEN 'month' THEN e.start_date IS NULL OR e.start_date >= date_trunc('month', current_date)::date
             ELSE true
           END
$$;
REVOKE ALL ON FUNCTION public.atlas_crawl_eligible(public.event_editions, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.atlas_crawl_eligible(public.event_editions, text) TO service_role;

-- Hands the scheduler editions that are due. Each is leased for 30 minutes so overlapping runs,
-- or a run and a manual refresh, never read the same edition at once.
CREATE FUNCTION public.claim_atlas_crawl(p_limit integer DEFAULT 3)
RETURNS TABLE (edition_id uuid, edition_name text, year integer, start_date date, end_date date, date_precision text, url text, crawl_pages jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    RETURN QUERY
    WITH due AS (
        SELECT e.id
        FROM public.event_editions e
        JOIN public.event_series s ON s.id = e.series_id
        WHERE public.atlas_crawl_eligible(e, coalesce(e.edition_url, s.website_url))
          AND (e.next_crawl_at IS NULL OR e.next_crawl_at <= now())
          AND (e.crawl_lease_until IS NULL OR e.crawl_lease_until < now())
        ORDER BY e.next_crawl_at NULLS FIRST, e.start_date NULLS LAST
        LIMIT greatest(1, least(p_limit, 10))
        FOR UPDATE OF e SKIP LOCKED
    )
    UPDATE public.event_editions e SET crawl_lease_until = now() + interval '30 minutes'
    FROM due, public.event_series s
    WHERE e.id = due.id AND s.id = e.series_id
    RETURNING e.id, e.name, e.year, e.start_date, e.end_date, e.date_precision, coalesce(e.edition_url, s.website_url), e.crawl_pages;
END $$;
REVOKE ALL ON FUNCTION public.claim_atlas_crawl(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_atlas_crawl(integer) TO service_role;

-- A member's "refresh now": same rules and lease, but not waiting for the schedule.
CREATE FUNCTION public.claim_atlas_crawl_one(p_edition uuid)
RETURNS TABLE (edition_id uuid, edition_name text, year integer, start_date date, end_date date, date_precision text, url text, crawl_pages jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    RETURN QUERY
    UPDATE public.event_editions e SET crawl_lease_until = now() + interval '30 minutes'
    FROM public.event_series s
    WHERE e.id = p_edition AND s.id = e.series_id
      AND public.atlas_crawl_eligible(e, coalesce(e.edition_url, s.website_url))
      AND (e.crawl_lease_until IS NULL OR e.crawl_lease_until < now())
    RETURNING e.id, e.name, e.year, e.start_date, e.end_date, e.date_precision, coalesce(e.edition_url, s.website_url), e.crawl_pages;
END $$;
REVOKE ALL ON FUNCTION public.claim_atlas_crawl_one(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_atlas_crawl_one(uuid) TO service_role;

-- Accepts or dismisses a detected change. Accepting writes the new value, makes it the
-- current evidence and closes the change, together.
CREATE FUNCTION public.review_atlas_change(p_change uuid, p_accept boolean) RETURNS void
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    c public.edition_changes;
    grp text;
    field text;
    v jsonb;
BEGIN
    IF NOT public.is_eventra_member() THEN RAISE EXCEPTION 'Membership required' USING ERRCODE = '42501'; END IF;
    SELECT * INTO c FROM public.edition_changes WHERE id = p_change FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Change not found'; END IF;
    IF c.status <> 'pending' THEN RAISE EXCEPTION 'This change was already reviewed' USING ERRCODE = '40001'; END IF;

    IF p_accept THEN
        grp := CASE WHEN c.field_key LIKE '%.%' THEN split_part(c.field_key, '.', 1) ELSE 'edition' END;
        field := CASE WHEN c.field_key LIKE '%.%' THEN split_part(c.field_key, '.', 2) ELSE c.field_key END;
        v := c.new_value;
        IF grp = 'edition' THEN
            IF field NOT IN ('start_date','end_date','city','country','venue','venue_address','expo_hours') THEN RAISE EXCEPTION 'Unsupported field'; END IF;
            IF field IN ('start_date','end_date') THEN
                EXECUTE format('UPDATE public.event_editions SET %I = ($1)::date%s WHERE id = $2', field,
                    CASE WHEN field = 'start_date' THEN ', date_precision = ''exact''' ELSE '' END)
                USING v #>> '{}', c.edition_id;
            ELSE
                EXECUTE format('UPDATE public.event_editions SET %I = $1 WHERE id = $2', field) USING v #>> '{}', c.edition_id;
            END IF;
        ELSIF grp = 'audience' THEN
            IF field NOT IN ('expected_attendees','exhibitor_count','speaker_count','track_count') THEN RAISE EXCEPTION 'Unsupported field'; END IF;
            INSERT INTO public.edition_audience (edition_id) VALUES (c.edition_id) ON CONFLICT (edition_id) DO NOTHING;
            EXECUTE format('UPDATE public.edition_audience SET %I = ($1)::integer WHERE edition_id = $2', field) USING v #>> '{}', c.edition_id;
        ELSIF grp = 'logistics' THEN
            IF field NOT IN ('shipping_notes','warehouse_address','venue_shipping_address','booth_inclusions','lead_capture_method','hotel_notes','venue_rules') THEN RAISE EXCEPTION 'Unsupported field'; END IF;
            INSERT INTO public.edition_logistics (edition_id) VALUES (c.edition_id) ON CONFLICT (edition_id) DO NOTHING;
            EXECUTE format('UPDATE public.edition_logistics SET %I = $1 WHERE edition_id = $2', field) USING v #>> '{}', c.edition_id;
        ELSE
            RAISE EXCEPTION 'Unsupported field';
        END IF;
        UPDATE public.edition_facts SET is_current = false WHERE edition_id = c.edition_id AND field_key = field AND is_current;
        UPDATE public.edition_facts SET is_current = true, verified_at = now(), verified_by = auth.uid()
        WHERE id = (SELECT id FROM public.edition_facts WHERE edition_id = c.edition_id AND field_key = field AND source_id IS NOT DISTINCT FROM c.source_id AND value = v ORDER BY extracted_at DESC LIMIT 1);
    END IF;

    UPDATE public.edition_changes SET status = CASE WHEN p_accept THEN 'accepted' ELSE 'dismissed' END, reviewed_at = now(), reviewed_by = auth.uid()
    WHERE id = p_change;
END $$;
REVOKE ALL ON FUNCTION public.review_atlas_change(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_atlas_change(uuid, boolean) TO authenticated;

COMMIT;
