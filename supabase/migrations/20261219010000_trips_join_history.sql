BEGIN;

-- Trips and My Events were two separate records of the same thing: an approved
-- trip to an event did not put the traveler on that event's list of people, and
-- the money on trips was invisible on the event's history. This joins them.

-- 1. An approved trip puts the traveler on the event's list for that year.
--    Nothing here may stop an approval: a clash (two people with the same name)
--    leaves the list as it was.
CREATE FUNCTION public.trip_joins_history() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    part uuid;
    person text;
    wanted_role text;
BEGIN
    IF NEW.status = 'approved' AND OLD.status IS DISTINCT FROM 'approved' THEN
        SELECT coalesce(nullif(trim(u.name), ''), u.email, a.email) INTO person
          FROM auth.users a LEFT JOIN public.users u ON u.id = a.id WHERE a.id = NEW.traveler_id;
        IF person IS NULL THEN RETURN NEW; END IF;
        wanted_role := CASE NEW.purpose WHEN 'booth' THEN 'booth_staff' WHEN 'speaking' THEN 'speaker' ELSE 'attendee' END;
        BEGIN
            SELECT id INTO part FROM public.company_participations WHERE edition_id = NEW.edition_id;
            IF part IS NULL THEN
                -- Someone is approved to go, so the company is attending.
                INSERT INTO public.company_participations (edition_id, participation_type, owner_id)
                VALUES (NEW.edition_id, 'attendee', NEW.traveler_id) RETURNING id INTO part;
            END IF;
            UPDATE public.participation_attendees SET
                user_id = NEW.traveler_id, trip_request_id = NEW.id, is_demo = false,
                status = CASE WHEN status = 'cancelled' THEN 'planned' ELSE status END
            WHERE participation_id = part AND organization_id = NEW.organization_id
              AND (user_id = NEW.traveler_id OR (user_id IS NULL AND lower(trim(name)) = lower(trim(person))));
            IF NOT FOUND THEN
                INSERT INTO public.participation_attendees (organization_id, participation_id, user_id, name, role, status, trip_request_id)
                VALUES (NEW.organization_id, part, NEW.traveler_id, left(person, 200), wanted_role, 'planned', NEW.id);
            END IF;
        EXCEPTION WHEN unique_violation OR check_violation THEN
            NULL;
        END;
    ELSIF OLD.status IN ('approved', 'booking', 'booked') AND NEW.status IN ('cancelled', 'rejected', 'returned', 'draft') THEN
        -- The trip is off. Someone already marked as having attended is left alone.
        UPDATE public.participation_attendees SET status = 'cancelled'
         WHERE trip_request_id = NEW.id AND organization_id = NEW.organization_id AND status = 'planned';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.trip_joins_history() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trip_requests_join_history AFTER UPDATE OF status ON public.trip_requests
    FOR EACH ROW EXECUTE FUNCTION public.trip_joins_history();

-- 2. Travel money per event year, for the whole company. Trip requests are
--    private to the traveler, their supervisor, administrators and the payer, so
--    members get totals only: no traveler, no item.
CREATE FUNCTION public.edition_travel_totals()
RETURNS TABLE (edition_id uuid, currency text, trips integer, planned_minor bigint, actual_minor bigint, unpriced integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT t.edition_id, i.currency::text, count(DISTINCT t.id)::integer,
           coalesce(sum(i.amount_minor), 0)::bigint,
           coalesce(sum(i.actual_minor) FILTER (WHERE i.booking_status IN ('booked', 'paid')), 0)::bigint,
           (count(*) FILTER (WHERE i.amount_minor IS NULL))::integer
      FROM public.trip_requests t
      JOIN public.trip_request_items i ON i.trip_request_id = t.id AND i.booking_status <> 'cancelled'
     WHERE t.organization_id = public.current_org_id() AND t.status IN ('approved', 'booking', 'booked')
     GROUP BY t.edition_id, i.currency
$$;
REVOKE ALL ON FUNCTION public.edition_travel_totals() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.edition_travel_totals() TO authenticated;

-- 3. Trips approved before this existed.
DO $$
DECLARE
    t record;
    part uuid;
    person text;
BEGIN
    FOR t IN SELECT * FROM public.trip_requests WHERE status IN ('approved', 'booking', 'booked') LOOP
        SELECT coalesce(nullif(trim(u.name), ''), u.email, a.email) INTO person
          FROM auth.users a LEFT JOIN public.users u ON u.id = a.id WHERE a.id = t.traveler_id;
        CONTINUE WHEN person IS NULL;
        SELECT id INTO part FROM public.company_participations WHERE edition_id = t.edition_id;
        IF part IS NULL THEN
            INSERT INTO public.company_participations (edition_id, participation_type, owner_id)
            VALUES (t.edition_id, 'attendee', t.traveler_id) RETURNING id INTO part;
        END IF;
        CONTINUE WHEN EXISTS (SELECT 1 FROM public.participation_attendees a WHERE a.participation_id = part
            AND (a.user_id = t.traveler_id OR lower(trim(a.name)) = lower(trim(person))));
        INSERT INTO public.participation_attendees (organization_id, participation_id, user_id, name, role, status, trip_request_id, created_by)
        VALUES (t.organization_id, part, t.traveler_id, left(person, 200),
            CASE t.purpose WHEN 'booth' THEN 'booth_staff' WHEN 'speaking' THEN 'speaker' ELSE 'attendee' END, 'planned', t.id, t.traveler_id);
    END LOOP;
END $$;

COMMIT;
