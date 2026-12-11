BEGIN;

-- How the company takes part in an event was stored twice: events.engagement_type
-- (My Events) and company_participations.participation_type (the company's record
-- of a library edition). The two drifted apart. The participation record is now the
-- source of truth and events.engagement_type mirrors it: a change on either side
-- is carried to the other by the triggers below, so the two can no longer disagree.
--
-- An event and a participation belong together when the participation points at the
-- event (event_id), or the participation's edition was seeded from it (legacy_event_id).

CREATE FUNCTION public.engagement_for_participation(p_type text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
    SELECT CASE p_type
        WHEN 'sponsor' THEN 'Sponsor' WHEN 'exhibitor' THEN 'Exhibit'
        WHEN 'attendee' THEN 'Attend' WHEN 'speaker' THEN 'Speaking'
        -- Watching, and every way of not going, is "Follow" on the event.
        WHEN 'watching' THEN 'Follow' WHEN 'declined' THEN 'Follow'
        WHEN 'withdrawn' THEN 'Follow' WHEN 'not_pursued' THEN 'Follow'
    END
$$;

CREATE FUNCTION public.participation_for_engagement(p_engagement text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
    SELECT CASE p_engagement
        WHEN 'Sponsor' THEN 'sponsor' WHEN 'Exhibit' THEN 'exhibitor'
        WHEN 'Attend' THEN 'attendee' WHEN 'Speaking' THEN 'speaker'
        WHEN 'Follow' THEN 'watching'
    END
$$;

-- Participation -> event.
CREATE FUNCTION public.sync_event_engagement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE target text := public.engagement_for_participation(NEW.participation_type);
BEGIN
    IF target IS NULL THEN RETURN NEW; END IF;
    UPDATE public.events
       SET engagement_type = target
     WHERE id IN (NEW.event_id, (SELECT legacy_event_id FROM public.event_editions WHERE id = NEW.edition_id))
       AND engagement_type IS DISTINCT FROM target
       -- An event with no engagement recorded is not labelled "Follow" just because it is in the library.
       AND NOT (engagement_type IS NULL AND target = 'Follow');
    RETURN NEW;
END $$;

-- Event -> participation.
CREATE FUNCTION public.sync_participation_type() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    target text := public.participation_for_engagement(NEW.engagement_type);
    taking_part boolean;
BEGIN
    IF target IS NULL THEN RETURN NEW; END IF;
    IF TG_OP = 'UPDATE' AND NEW.engagement_type IS NOT DISTINCT FROM OLD.engagement_type THEN RETURN NEW; END IF;
    taking_part := target <> 'watching';
    UPDATE public.company_participations p
       SET participation_type = target,
           -- Taking part needs an owner. Use the person making the change; with no session, say so plainly.
           owner_id = CASE WHEN taking_part AND p.owner_id IS NULL AND p.owner_names IS NULL THEN auth.uid() ELSE p.owner_id END,
           owner_names = CASE WHEN taking_part AND p.owner_id IS NULL AND p.owner_names IS NULL AND auth.uid() IS NULL THEN 'Not assigned' ELSE p.owner_names END
     WHERE (p.event_id = NEW.id OR p.edition_id IN (SELECT id FROM public.event_editions WHERE legacy_event_id = NEW.id))
       AND p.participation_type IS DISTINCT FROM target
       -- "Follow" does not reopen a decision not to go.
       AND NOT (target = 'watching' AND p.participation_type IN ('declined', 'withdrawn', 'not_pursued'));
    RETURN NEW;
END $$;

-- Linking an event to the library creates its participation as "watching". When the
-- event already says how the company takes part, the new record starts from that.
CREATE FUNCTION public.adopt_event_engagement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE target text;
BEGIN
    IF NEW.event_id IS NULL OR NEW.participation_type <> 'watching' THEN RETURN NEW; END IF;
    IF TG_OP = 'UPDATE' AND NEW.event_id IS NOT DISTINCT FROM OLD.event_id THEN RETURN NEW; END IF;
    SELECT public.participation_for_engagement(engagement_type) INTO target FROM public.events WHERE id = NEW.event_id;
    IF target IS NULL OR target = 'watching' THEN RETURN NEW; END IF;
    NEW.participation_type := target;
    IF NEW.owner_id IS NULL AND NEW.owner_names IS NULL THEN
        IF auth.uid() IS NOT NULL THEN NEW.owner_id := auth.uid(); ELSE NEW.owner_names := 'Not assigned'; END IF;
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER company_participations_adopt_engagement BEFORE INSERT OR UPDATE OF event_id ON public.company_participations
    FOR EACH ROW EXECUTE FUNCTION public.adopt_event_engagement();
CREATE TRIGGER company_participations_sync_event AFTER INSERT OR UPDATE OF participation_type, event_id ON public.company_participations
    FOR EACH ROW EXECUTE FUNCTION public.sync_event_engagement();
-- Named to run after events_link_library, which creates the participation for a new event.
CREATE TRIGGER events_sync_participation AFTER INSERT OR UPDATE OF engagement_type ON public.events
    FOR EACH ROW EXECUTE FUNCTION public.sync_participation_type();

-- Bring existing events in line with their participation record. Events with no
-- engagement recorded are left alone. Returns how many events changed.
CREATE FUNCTION public.align_event_engagement() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE changed integer;
BEGIN
    WITH linked AS (
        SELECT ev.id, public.engagement_for_participation(coalesce(p1.participation_type, p2.participation_type)) AS target
          FROM public.events ev
          LEFT JOIN public.company_participations p1 ON p1.event_id = ev.id
          LEFT JOIN public.event_editions ed ON ed.legacy_event_id = ev.id
          LEFT JOIN public.company_participations p2 ON p2.edition_id = ed.id AND p1.id IS NULL
         WHERE ev.deleted_at IS NULL AND ev.engagement_type IS NOT NULL
    )
    UPDATE public.events ev SET engagement_type = l.target
      FROM linked l
     WHERE ev.id = l.id AND l.target IS NOT NULL AND ev.engagement_type IS DISTINCT FROM l.target;
    GET DIAGNOSTICS changed = ROW_COUNT;
    RETURN changed;
END $$;

REVOKE ALL ON FUNCTION public.engagement_for_participation(text), public.participation_for_engagement(text),
    public.sync_event_engagement(), public.sync_participation_type(), public.adopt_event_engagement(),
    public.align_event_engagement() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.engagement_for_participation(text), public.participation_for_engagement(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.align_event_engagement() TO service_role;

SELECT public.align_event_engagement();

COMMIT;
