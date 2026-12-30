BEGIN;

-- My Events is the company's own record of an event across its years: whether
-- we took part, what it cost, who went, where they stayed and what we learned.
-- The library (series, editions, facts) stays about the event alone.
--
-- Costs already live in participation_costs. This adds the three things that
-- had no home: the people who went, their lodging, and the review afterwards.
-- All three are company data and carry organization_id.
--
-- is_demo marks placeholder rows added so the pages can be built and shown
-- before real history is entered. Remove them with:
--   DELETE FROM public.participation_attendees WHERE is_demo;   -- stays go with them
--   DELETE FROM public.participation_reviews WHERE is_demo;
--   DELETE FROM public.participation_costs WHERE is_demo;

ALTER TABLE public.participation_costs ADD COLUMN is_demo boolean NOT NULL DEFAULT false;

-- ------------------------------------------------------------- attendees ---

CREATE TABLE public.participation_attendees (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    participation_id uuid NOT NULL REFERENCES public.company_participations(id) ON DELETE CASCADE,
    -- A member, when the person has an account. People from earlier years may
    -- have left, so the name is always kept as it was written.
    user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 200),
    role text NOT NULL DEFAULT 'attendee' CHECK (role IN ('owner','attendee','booth_staff','speaker')),
    status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','attended','cancelled')),
    -- The approved trip this person travelled on, when there was one.
    trip_request_id uuid REFERENCES public.trip_requests(id) ON DELETE SET NULL,
    notes text CHECK (notes IS NULL OR length(notes) <= 2000),
    is_demo boolean NOT NULL DEFAULT false,
    created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX participation_attendees_name ON public.participation_attendees (participation_id, lower(trim(name)));
CREATE UNIQUE INDEX participation_attendees_user ON public.participation_attendees (participation_id, user_id) WHERE user_id IS NOT NULL;
CREATE INDEX participation_attendees_org ON public.participation_attendees (organization_id);

-- ---------------------------------------------------------------- stays ----
-- Where a person stayed. Money follows the trip tables: whole minor units
-- (cents) with a currency, and NULL when not known. Unknown is never 0.

CREATE TABLE public.attendee_stays (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    attendee_id uuid NOT NULL REFERENCES public.participation_attendees(id) ON DELETE CASCADE,
    hotel_name text NOT NULL CHECK (length(trim(hotel_name)) BETWEEN 1 AND 200),
    -- Set when it is one of the event's official hotels in the library.
    edition_hotel_id uuid REFERENCES public.edition_hotels(id) ON DELETE SET NULL,
    check_in date,
    check_out date,
    occupants smallint NOT NULL DEFAULT 1 CHECK (occupants BETWEEN 1 AND 6),
    nightly_rate_minor bigint CHECK (nightly_rate_minor >= 0),
    total_minor bigint CHECK (total_minor >= 0),
    currency char(3) NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),
    confirmation_number text CHECK (confirmation_number IS NULL OR length(confirmation_number) <= 100),
    notes text CHECK (notes IS NULL OR length(notes) <= 2000),
    is_demo boolean NOT NULL DEFAULT false,
    created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (check_in IS NULL OR check_out IS NULL OR check_out > check_in)
);
CREATE INDEX attendee_stays_attendee ON public.attendee_stays (attendee_id);
CREATE INDEX attendee_stays_org ON public.attendee_stays (organization_id);

-- --------------------------------------------------------------- reviews ---
-- One review per company per participation, written after the event and shown
-- when next year's edition is being decided.

CREATE TABLE public.participation_reviews (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    participation_id uuid NOT NULL REFERENCES public.company_participations(id) ON DELETE CASCADE,
    rating smallint CHECK (rating BETWEEN 1 AND 5),
    go_again text CHECK (go_again IN ('yes','maybe','no')),
    leads_captured integer CHECK (leads_captured >= 0),
    meetings_held integer CHECK (meetings_held >= 0),
    pipeline_minor bigint CHECK (pipeline_minor >= 0),
    currency char(3) NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),
    went_well text CHECK (went_well IS NULL OR length(went_well) <= 4000),
    to_improve text CHECK (to_improve IS NULL OR length(to_improve) <= 4000),
    summary text CHECK (summary IS NULL OR length(summary) <= 4000),
    is_demo boolean NOT NULL DEFAULT false,
    -- The member who last changed the review.
    updated_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
    created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (organization_id, participation_id)
);

-- ----------------------------------------------------------------- guards --
-- The company comes from the session, never from the request. With no session
-- (service role, SQL editor) the caller must say which company.

CREATE FUNCTION public.guard_participation_record() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        NEW.organization_id := OLD.organization_id;
        NEW.participation_id := OLD.participation_id;
        NEW.created_by := OLD.created_by;
    ELSIF auth.uid() IS NOT NULL THEN
        NEW.organization_id := public.current_org_id();
        NEW.created_by := auth.uid();
        IF NEW.organization_id IS NULL THEN RAISE EXCEPTION 'Membership required' USING ERRCODE = '42501'; END IF;
    END IF;
    IF TG_TABLE_NAME = 'participation_attendees' THEN
        IF NEW.user_id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM public.eventra_members WHERE user_id = NEW.user_id AND organization_id = NEW.organization_id) THEN
            RAISE EXCEPTION 'The attendee must be a member of this company, or be entered by name only' USING ERRCODE = '23514';
        END IF;
        IF NEW.trip_request_id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM public.trip_requests WHERE id = NEW.trip_request_id AND organization_id = NEW.organization_id) THEN
            RAISE EXCEPTION 'The trip belongs to another company' USING ERRCODE = '23514';
        END IF;
    ELSIF auth.uid() IS NOT NULL THEN
        NEW.updated_by := auth.uid();
    END IF;
    RETURN NEW;
END $$;

-- A stay belongs to its attendee's company.
CREATE FUNCTION public.guard_attendee_stay() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        NEW.attendee_id := OLD.attendee_id;
        NEW.created_by := OLD.created_by;
    ELSIF auth.uid() IS NOT NULL THEN
        NEW.created_by := auth.uid();
    END IF;
    SELECT organization_id INTO NEW.organization_id FROM public.participation_attendees WHERE id = NEW.attendee_id;
    IF NEW.organization_id IS NULL THEN RAISE EXCEPTION 'Attendee not found' USING ERRCODE = 'P0002'; END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_participation_record(), public.guard_attendee_stay() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER participation_attendees_guard BEFORE INSERT OR UPDATE ON public.participation_attendees
    FOR EACH ROW EXECUTE FUNCTION public.guard_participation_record();
CREATE TRIGGER participation_reviews_guard BEFORE INSERT OR UPDATE ON public.participation_reviews
    FOR EACH ROW EXECUTE FUNCTION public.guard_participation_record();
CREATE TRIGGER attendee_stays_guard BEFORE INSERT OR UPDATE ON public.attendee_stays
    FOR EACH ROW EXECUTE FUNCTION public.guard_attendee_stay();

-- ----------------------------------------------------------------- access --
-- Members of the company read, add and change. The person who added a row, or
-- a company administrator, can remove it.

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['participation_attendees','attendee_stays','participation_reviews']
    LOOP
        EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()', t || '_updated_at', t);
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
        EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
        EXECUTE format('CREATE POLICY org_read ON public.%I FOR SELECT TO authenticated USING (organization_id = public.current_org_id())', t);
        EXECUTE format('CREATE POLICY org_insert ON public.%I FOR INSERT TO authenticated WITH CHECK (organization_id = public.current_org_id())', t);
        EXECUTE format('CREATE POLICY org_update ON public.%I FOR UPDATE TO authenticated USING (organization_id = public.current_org_id()) WITH CHECK (organization_id = public.current_org_id())', t);
        EXECUTE format('CREATE POLICY org_delete ON public.%I FOR DELETE TO authenticated USING (organization_id = public.current_org_id() AND (created_by = auth.uid() OR public.is_org_admin(organization_id)))', t);
    END LOOP;
END $$;

COMMIT;
