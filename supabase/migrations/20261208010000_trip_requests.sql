BEGIN;

-- Trip requests (R1). A member plans a trip to a library edition (pass, dates,
-- flight, hotel, other costs), their supervisor approves it, and the company's
-- payer books it and records what was actually paid. Nothing here takes a
-- payment or stores card details.
--
-- Eventra will serve more than one company, so every company-owned table added
-- from now on carries organization_id. Library tables (event facts, official
-- hotels) stay shared by all companies.

-- ------------------------------------------------------------ companies ----

CREATE TABLE public.organizations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 200),
    currency char(3) NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),
    -- The one person who books and pays for approved trips.
    payer_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- The pilot company. Every existing member belongs to it.
INSERT INTO public.organizations (id, name) VALUES ('7d0c3a52-5b8e-4c3e-9f1a-0a5e1c000001', 'OneSource Cloud');
ALTER TABLE public.eventra_members ADD COLUMN organization_id uuid REFERENCES public.organizations(id) ON DELETE RESTRICT;
UPDATE public.eventra_members SET organization_id = '7d0c3a52-5b8e-4c3e-9f1a-0a5e1c000001';
ALTER TABLE public.eventra_members ALTER COLUMN organization_id SET NOT NULL;
CREATE INDEX eventra_members_org ON public.eventra_members (organization_id);

CREATE FUNCTION public.current_org_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT organization_id FROM public.eventra_members WHERE user_id = auth.uid()
$$;
CREATE FUNCTION public.is_org_admin(p_org uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT auth.uid() IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.eventra_members WHERE user_id = auth.uid() AND organization_id = p_org AND role = 'admin')
$$;
CREATE FUNCTION public.is_org_payer(p_org uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT auth.uid() IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.organizations o JOIN public.eventra_members m ON m.organization_id = o.id AND m.user_id = auth.uid()
        WHERE o.id = p_org AND o.payer_user_id = auth.uid())
$$;
REVOKE ALL ON FUNCTION public.current_org_id(), public.is_org_admin(uuid), public.is_org_payer(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_org_id(), public.is_org_admin(uuid), public.is_org_payer(uuid) TO authenticated, service_role;

ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.organizations FROM anon, authenticated;
GRANT SELECT, UPDATE ON public.organizations TO authenticated;
GRANT ALL ON public.organizations TO service_role;
CREATE POLICY org_read ON public.organizations FOR SELECT TO authenticated USING (id = public.current_org_id());
CREATE POLICY org_admin_update ON public.organizations FOR UPDATE TO authenticated
    USING (public.is_org_admin(id)) WITH CHECK (public.is_org_admin(id));

-- The payer must be a member of the same company.
CREATE FUNCTION public.check_org_payer() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF NEW.payer_user_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.eventra_members WHERE user_id = NEW.payer_user_id AND organization_id = NEW.id) THEN
        RAISE EXCEPTION 'The payer must be a member of this company' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER organizations_payer BEFORE INSERT OR UPDATE OF payer_user_id ON public.organizations
    FOR EACH ROW EXECUTE FUNCTION public.check_org_payer();
CREATE TRIGGER organizations_updated_at BEFORE UPDATE ON public.organizations
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- A member's travel profile: who approves their trips, where they fly from.
CREATE TABLE public.member_settings (
    user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    supervisor_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    home_city text CHECK (home_city IS NULL OR length(trim(home_city)) BETWEEN 1 AND 120),
    home_airport char(3) CHECK (home_airport IS NULL OR home_airport ~ '^[A-Z]{3}$'),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (supervisor_user_id IS NULL OR supervisor_user_id <> user_id)
);
CREATE INDEX member_settings_org ON public.member_settings (organization_id);
CREATE INDEX member_settings_supervisor ON public.member_settings (supervisor_user_id);

-- Settings belong to the member's company; only an administrator assigns supervisors.
CREATE FUNCTION public.guard_member_settings() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE org uuid;
BEGIN
    SELECT organization_id INTO org FROM public.eventra_members WHERE user_id = NEW.user_id;
    IF org IS NULL THEN RAISE EXCEPTION 'Not a member' USING ERRCODE = '42501'; END IF;
    NEW.organization_id := org;
    IF auth.uid() IS NOT NULL AND NOT public.is_org_admin(org)
       AND NEW.supervisor_user_id IS DISTINCT FROM (CASE WHEN TG_OP = 'UPDATE' THEN OLD.supervisor_user_id END) THEN
        RAISE EXCEPTION 'Only an administrator can assign supervisors' USING ERRCODE = '42501';
    END IF;
    IF NEW.supervisor_user_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.eventra_members WHERE user_id = NEW.supervisor_user_id AND organization_id = org) THEN
        RAISE EXCEPTION 'The supervisor must be a member of the same company' USING ERRCODE = '23514';
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
END $$;
CREATE TRIGGER member_settings_guard BEFORE INSERT OR UPDATE ON public.member_settings
    FOR EACH ROW EXECUTE FUNCTION public.guard_member_settings();

ALTER TABLE public.member_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.member_settings FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.member_settings TO authenticated;
GRANT ALL ON public.member_settings TO service_role;
CREATE POLICY settings_read ON public.member_settings FOR SELECT TO authenticated USING (organization_id = public.current_org_id());
CREATE POLICY settings_insert ON public.member_settings FOR INSERT TO authenticated
    WITH CHECK (user_id = auth.uid() OR public.is_org_admin(public.current_org_id()));
CREATE POLICY settings_update ON public.member_settings FOR UPDATE TO authenticated
    USING (organization_id = public.current_org_id() AND (user_id = auth.uid() OR public.is_org_admin(organization_id)))
    WITH CHECK (organization_id = public.current_org_id() AND (user_id = auth.uid() OR public.is_org_admin(organization_id)));

-- People in my company, for supervisor and payer pickers and for showing names.
CREATE FUNCTION public.list_org_members()
RETURNS TABLE (user_id uuid, name text, email text, role text, supervisor_user_id uuid, home_city text, home_airport text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT m.user_id, coalesce(nullif(u.name, ''), u.email, a.email), coalesce(u.email, a.email), m.role,
           s.supervisor_user_id, s.home_city, s.home_airport
    FROM public.eventra_members m
    JOIN auth.users a ON a.id = m.user_id
    LEFT JOIN public.users u ON u.id = m.user_id
    LEFT JOIN public.member_settings s ON s.user_id = m.user_id
    WHERE m.organization_id = public.current_org_id()
    ORDER BY 2
$$;
REVOKE ALL ON FUNCTION public.list_org_members() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_org_members() TO authenticated;

-- Company travel policy. Money is stored in minor units (cents) with a currency.
CREATE TABLE public.travel_policies (
    organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
    hotel_nightly_cap_minor bigint NOT NULL DEFAULT 20000 CHECK (hotel_nightly_cap_minor >= 0),
    meal_daily_minor bigint NOT NULL DEFAULT 5000 CHECK (meal_daily_minor >= 0),
    currency char(3) NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),
    -- Arriving earlier / leaving later than this many days around the event needs a reason.
    flexible_days smallint NOT NULL DEFAULT 2 CHECK (flexible_days BETWEEN 0 AND 14),
    updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.travel_policies (organization_id) VALUES ('7d0c3a52-5b8e-4c3e-9f1a-0a5e1c000001');
CREATE TRIGGER travel_policies_updated_at BEFORE UPDATE ON public.travel_policies
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
ALTER TABLE public.travel_policies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.travel_policies FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.travel_policies TO authenticated;
GRANT ALL ON public.travel_policies TO service_role;
CREATE POLICY policy_read ON public.travel_policies FOR SELECT TO authenticated USING (organization_id = public.current_org_id());
CREATE POLICY policy_admin_insert ON public.travel_policies FOR INSERT TO authenticated WITH CHECK (public.is_org_admin(organization_id));
CREATE POLICY policy_admin_update ON public.travel_policies FOR UPDATE TO authenticated
    USING (public.is_org_admin(organization_id)) WITH CHECK (public.is_org_admin(organization_id));

-- ---------------------------------------------- library: official hotels ----

-- Hotels the organizer lists for an edition (room block, event rate). Public
-- event facts, shared by every company like the rest of the library.
CREATE TABLE public.edition_hotels (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    edition_id uuid NOT NULL REFERENCES public.event_editions(id) ON DELETE CASCADE,
    name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 200),
    address text,
    distance_note text,
    nightly_rate numeric(12,2) CHECK (nightly_rate >= 0),
    currency char(3) CHECK (currency ~ '^[A-Z]{3}$'),
    booking_url text CHECK (booking_url IS NULL OR booking_url ~* '^https?://'),
    booking_deadline date,
    notes text,
    source_id uuid REFERENCES public.sources(id) ON DELETE SET NULL,
    quote text,
    page integer CHECK (page > 0),
    sort_order integer NOT NULL DEFAULT 0,
    created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (nightly_rate IS NULL OR currency IS NOT NULL)
);
CREATE INDEX edition_hotels_edition ON public.edition_hotels (edition_id, sort_order);
CREATE UNIQUE INDEX edition_hotels_unique ON public.edition_hotels (edition_id, lower(name));
CREATE TRIGGER edition_hotels_updated_at BEFORE UPDATE ON public.edition_hotels
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
ALTER TABLE public.edition_hotels ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.edition_hotels FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.edition_hotels TO authenticated;
GRANT ALL ON public.edition_hotels TO service_role;
CREATE POLICY member_read ON public.edition_hotels FOR SELECT TO authenticated USING (public.is_eventra_member());
CREATE POLICY member_insert ON public.edition_hotels FOR INSERT TO authenticated WITH CHECK (public.is_eventra_member());
CREATE POLICY member_update ON public.edition_hotels FOR UPDATE TO authenticated USING (public.is_eventra_member()) WITH CHECK (public.is_eventra_member());
CREATE POLICY admin_delete ON public.edition_hotels FOR DELETE TO authenticated USING (public.is_eventra_admin());

-- ---------------------------------------------------------- trip requests ----

CREATE TABLE public.trip_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
    edition_id uuid NOT NULL REFERENCES public.event_editions(id) ON DELETE RESTRICT,
    -- The company's own event workspace (tasks, leads), when there is one.
    event_id uuid REFERENCES public.events(id) ON DELETE SET NULL,
    traveler_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT,
    purpose text NOT NULL DEFAULT 'meetings' CHECK (purpose IN ('meetings','booth','networking','learning','speaking','other')),
    depart_on date,
    return_on date,
    origin_city text,
    origin_airport char(3) CHECK (origin_airport IS NULL OR origin_airport ~ '^[A-Z]{3}$'),
    status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','approved','rejected','returned','booking','booked','cancelled')),
    -- +1 on every submission; an approval is for one version only.
    version integer NOT NULL DEFAULT 0,
    approver_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    submitted_at timestamptz,
    decided_at timestamptz,
    decision_note text,
    -- Snapshot taken at submission.
    total_minor bigint CHECK (total_minor >= 0),
    currency char(3) NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),
    over_policy boolean NOT NULL DEFAULT false,
    over_policy_reason text,
    -- Why the trip starts or ends well outside the event dates.
    date_reason text,
    notes text,
    created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (return_on IS NULL OR depart_on IS NULL OR return_on >= depart_on)
);
CREATE INDEX trip_requests_org ON public.trip_requests (organization_id, status);
CREATE INDEX trip_requests_traveler ON public.trip_requests (traveler_id);
CREATE INDEX trip_requests_approver ON public.trip_requests (approver_id) WHERE status = 'submitted';
CREATE INDEX trip_requests_edition ON public.trip_requests (edition_id);
-- One live request per person per edition.
CREATE UNIQUE INDEX trip_requests_one_live ON public.trip_requests (traveler_id, edition_id) WHERE status NOT IN ('cancelled','rejected');

CREATE TABLE public.trip_request_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
    trip_request_id uuid NOT NULL REFERENCES public.trip_requests(id) ON DELETE CASCADE,
    kind text NOT NULL CHECK (kind IN ('ticket','flight','hotel','ground','meals','other')),
    label text NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 300),
    -- Flight legs, hotel name and nights, etc. Shape is set by the application per kind.
    details jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(details) = 'object'),
    quantity numeric(8,2) NOT NULL DEFAULT 1 CHECK (quantity > 0),
    -- Hotel: the room's nightly rate. Meals: per day.
    unit_minor bigint CHECK (unit_minor >= 0),
    -- People sharing the room; the traveler pays amount_minor (their share).
    occupants smallint NOT NULL DEFAULT 1 CHECK (occupants BETWEEN 1 AND 4),
    -- This traveler's cost for the item. NULL = not priced yet (never 0 for unknown).
    amount_minor bigint CHECK (amount_minor >= 0),
    currency char(3) NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),
    ticket_type_id uuid REFERENCES public.ticket_types(id) ON DELETE SET NULL,
    hotel_id uuid REFERENCES public.edition_hotels(id) ON DELETE SET NULL,
    uses_included_pass boolean NOT NULL DEFAULT false,
    url text CHECK (url IS NULL OR url ~* '^https?://'),
    -- Filled by the payer. Booked is not paid; a confirmation number is not a ticket.
    booking_status text NOT NULL DEFAULT 'planned' CHECK (booking_status IN ('planned','booked','paid','cancelled')),
    actual_minor bigint CHECK (actual_minor >= 0),
    confirmation_ref text,
    booking_note text,
    booked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    booked_at timestamptz,
    paid_at timestamptz,
    sort_order integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX trip_request_items_request ON public.trip_request_items (trip_request_id, sort_order);

CREATE TABLE public.trip_approvals (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
    trip_request_id uuid NOT NULL REFERENCES public.trip_requests(id) ON DELETE CASCADE,
    version integer NOT NULL,
    total_minor bigint,
    currency char(3) NOT NULL,
    over_policy boolean NOT NULL,
    approver_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    decision text NOT NULL CHECK (decision IN ('approved','rejected','returned')),
    note text,
    decided_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX trip_approvals_request ON public.trip_approvals (trip_request_id, decided_at);

CREATE TRIGGER trip_requests_updated_at BEFORE UPDATE ON public.trip_requests FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trip_request_items_updated_at BEFORE UPDATE ON public.trip_request_items FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Workflow fields only change through the functions below; they set this flag.
CREATE FUNCTION public.trip_workflow_call() RETURNS boolean
LANGUAGE sql STABLE SET search_path = '' AS $$ SELECT coalesce(current_setting('eventra.trip_workflow', true), '') = 'on' $$;

CREATE FUNCTION public.guard_trip_request() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF public.trip_workflow_call() OR auth.uid() IS NULL THEN RETURN NEW; END IF;
    IF TG_OP = 'INSERT' THEN
        NEW.organization_id := public.current_org_id();
        IF NEW.organization_id IS NULL THEN RAISE EXCEPTION 'Membership required' USING ERRCODE = '42501'; END IF;
        NEW.traveler_id := auth.uid();
        NEW.created_by := auth.uid();
        NEW.status := 'draft'; NEW.version := 0; NEW.approver_id := NULL; NEW.submitted_at := NULL; NEW.decided_at := NULL;
        NEW.decision_note := NULL; NEW.total_minor := NULL; NEW.over_policy := false;
        SELECT currency INTO NEW.currency FROM public.travel_policies WHERE organization_id = NEW.organization_id;
        NEW.currency := coalesce(NEW.currency, 'USD');
        -- Link the company's event workspace for this edition, if any.
        IF NEW.event_id IS NULL THEN
            SELECT event_id INTO NEW.event_id FROM public.company_participations WHERE edition_id = NEW.edition_id;
        END IF;
        RETURN NEW;
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status OR NEW.version IS DISTINCT FROM OLD.version
       OR NEW.approver_id IS DISTINCT FROM OLD.approver_id OR NEW.submitted_at IS DISTINCT FROM OLD.submitted_at
       OR NEW.decided_at IS DISTINCT FROM OLD.decided_at OR NEW.decision_note IS DISTINCT FROM OLD.decision_note
       OR NEW.total_minor IS DISTINCT FROM OLD.total_minor OR NEW.over_policy IS DISTINCT FROM OLD.over_policy
       OR NEW.organization_id IS DISTINCT FROM OLD.organization_id OR NEW.traveler_id IS DISTINCT FROM OLD.traveler_id
       OR NEW.edition_id IS DISTINCT FROM OLD.edition_id OR NEW.currency IS DISTINCT FROM OLD.currency
       OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
        RAISE EXCEPTION 'Use the submit, decision or cancel actions to change this' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trip_requests_guard BEFORE INSERT OR UPDATE ON public.trip_requests FOR EACH ROW EXECUTE FUNCTION public.guard_trip_request();

CREATE FUNCTION public.guard_trip_item() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE parent public.trip_requests;
BEGIN
    IF public.trip_workflow_call() OR auth.uid() IS NULL THEN RETURN NEW; END IF;
    SELECT * INTO parent FROM public.trip_requests WHERE id = NEW.trip_request_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Trip request not found'; END IF;
    NEW.organization_id := parent.organization_id;
    NEW.currency := parent.currency;
    IF TG_OP = 'INSERT' THEN
        NEW.booking_status := 'planned'; NEW.actual_minor := NULL; NEW.confirmation_ref := NULL; NEW.booking_note := NULL;
        NEW.booked_by := NULL; NEW.booked_at := NULL; NEW.paid_at := NULL;
    ELSIF NEW.booking_status IS DISTINCT FROM OLD.booking_status OR NEW.actual_minor IS DISTINCT FROM OLD.actual_minor
       OR NEW.confirmation_ref IS DISTINCT FROM OLD.confirmation_ref OR NEW.booking_note IS DISTINCT FROM OLD.booking_note
       OR NEW.booked_by IS DISTINCT FROM OLD.booked_by OR NEW.booked_at IS DISTINCT FROM OLD.booked_at
       OR NEW.paid_at IS DISTINCT FROM OLD.paid_at OR NEW.trip_request_id IS DISTINCT FROM OLD.trip_request_id THEN
        RAISE EXCEPTION 'Booking details are recorded by the payer' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trip_request_items_guard BEFORE INSERT OR UPDATE ON public.trip_request_items FOR EACH ROW EXECUTE FUNCTION public.guard_trip_item();

ALTER TABLE public.trip_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trip_request_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trip_approvals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.trip_requests, public.trip_request_items, public.trip_approvals FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.trip_requests, public.trip_request_items TO authenticated;
GRANT SELECT ON public.trip_approvals TO authenticated;
GRANT ALL ON public.trip_requests, public.trip_request_items, public.trip_approvals TO service_role;

-- Who sees a request: the traveler, the approver it was sent to, company
-- administrators, and the payer once it is approved. Nobody outside the company.
CREATE FUNCTION public.can_see_trip(p_org uuid, p_traveler uuid, p_approver uuid, p_status text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT p_org = public.current_org_id() AND (
        p_traveler = auth.uid() OR p_approver = auth.uid() OR public.is_org_admin(p_org)
        OR (p_status IN ('approved','booking','booked') AND public.is_org_payer(p_org)))
$$;
REVOKE ALL ON FUNCTION public.can_see_trip(uuid, uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_see_trip(uuid, uuid, uuid, text) TO authenticated;

CREATE POLICY trip_read ON public.trip_requests FOR SELECT TO authenticated
    USING (public.can_see_trip(organization_id, traveler_id, approver_id, status));
CREATE POLICY trip_insert ON public.trip_requests FOR INSERT TO authenticated
    WITH CHECK (organization_id = public.current_org_id() AND traveler_id = auth.uid());
CREATE POLICY trip_update ON public.trip_requests FOR UPDATE TO authenticated
    USING (traveler_id = auth.uid() AND status IN ('draft','returned'))
    WITH CHECK (traveler_id = auth.uid() AND status IN ('draft','returned'));
-- A request that was never submitted can be deleted; afterwards it is cancelled instead.
CREATE POLICY trip_delete ON public.trip_requests FOR DELETE TO authenticated
    USING (traveler_id = auth.uid() AND status = 'draft' AND version = 0);

CREATE POLICY item_read ON public.trip_request_items FOR SELECT TO authenticated
    USING (EXISTS (SELECT 1 FROM public.trip_requests r WHERE r.id = trip_request_id));
CREATE POLICY item_write ON public.trip_request_items FOR INSERT TO authenticated
    WITH CHECK (EXISTS (SELECT 1 FROM public.trip_requests r WHERE r.id = trip_request_id AND r.traveler_id = auth.uid() AND r.status IN ('draft','returned')));
CREATE POLICY item_update ON public.trip_request_items FOR UPDATE TO authenticated
    USING (EXISTS (SELECT 1 FROM public.trip_requests r WHERE r.id = trip_request_id AND r.traveler_id = auth.uid() AND r.status IN ('draft','returned')))
    WITH CHECK (EXISTS (SELECT 1 FROM public.trip_requests r WHERE r.id = trip_request_id AND r.traveler_id = auth.uid() AND r.status IN ('draft','returned')));
CREATE POLICY item_delete ON public.trip_request_items FOR DELETE TO authenticated
    USING (EXISTS (SELECT 1 FROM public.trip_requests r WHERE r.id = trip_request_id AND r.traveler_id = auth.uid() AND r.status IN ('draft','returned')));

CREATE POLICY approval_read ON public.trip_approvals FOR SELECT TO authenticated
    USING (EXISTS (SELECT 1 FROM public.trip_requests r WHERE r.id = trip_request_id));

-- -------------------------------------------------------------- workflow ----

-- Submit (or resubmit) a request to the traveler's supervisor. Totals and the
-- policy check are computed here, from the stored items, not by the browser.
CREATE FUNCTION public.submit_trip_request(p_trip uuid, p_over_policy_reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    r public.trip_requests;
    pol public.travel_policies;
    ed public.event_editions;
    sup uuid;
    days integer;
    total bigint;
    over boolean := false;
    unpriced integer;
BEGIN
    SELECT * INTO r FROM public.trip_requests WHERE id = p_trip FOR UPDATE;
    IF NOT FOUND OR r.organization_id IS DISTINCT FROM public.current_org_id() THEN RAISE EXCEPTION 'Trip request not found' USING ERRCODE = 'P0002'; END IF;
    IF r.traveler_id <> auth.uid() THEN RAISE EXCEPTION 'Only the traveler can submit this request' USING ERRCODE = '42501'; END IF;
    IF r.status NOT IN ('draft','returned') THEN RAISE EXCEPTION 'This request was already submitted' USING ERRCODE = '40001'; END IF;
    IF r.depart_on IS NULL OR r.return_on IS NULL THEN RAISE EXCEPTION 'Choose travel dates first' USING ERRCODE = '23514'; END IF;

    SELECT supervisor_user_id INTO sup FROM public.member_settings WHERE user_id = r.traveler_id;
    IF sup IS NULL THEN RAISE EXCEPTION 'No supervisor is set for you. Ask an administrator to set one in Settings, Travel.' USING ERRCODE = '23514'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.eventra_members WHERE user_id = sup AND organization_id = r.organization_id) THEN
        RAISE EXCEPTION 'Your supervisor is no longer a member. Ask an administrator to update it.' USING ERRCODE = '23514';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.trip_request_items WHERE trip_request_id = r.id AND booking_status <> 'cancelled') THEN
        RAISE EXCEPTION 'Add at least one cost before submitting' USING ERRCODE = '23514';
    END IF;
    SELECT count(*) INTO unpriced FROM public.trip_request_items WHERE trip_request_id = r.id AND booking_status <> 'cancelled' AND amount_minor IS NULL;
    IF unpriced > 0 THEN RAISE EXCEPTION 'Every cost needs an amount (% without one)', unpriced USING ERRCODE = '23514'; END IF;

    SELECT * INTO ed FROM public.event_editions WHERE id = r.edition_id;
    SELECT * INTO pol FROM public.travel_policies WHERE organization_id = r.organization_id;
    IF ed.start_date IS NOT NULL AND ed.date_precision = 'exact' AND (
        r.depart_on < ed.start_date - coalesce(pol.flexible_days, 2)
        OR r.return_on > coalesce(ed.end_date, ed.start_date) + coalesce(pol.flexible_days, 2))
       AND coalesce(trim(r.date_reason), '') = '' THEN
        RAISE EXCEPTION 'The trip starts or ends more than % days outside the event. Add a reason for the dates.', coalesce(pol.flexible_days, 2) USING ERRCODE = '23514';
    END IF;

    days := r.return_on - r.depart_on + 1;
    IF pol.organization_id IS NOT NULL THEN
        -- Hotel: the room rate may not exceed the cap of everyone sharing it.
        over := EXISTS (SELECT 1 FROM public.trip_request_items WHERE trip_request_id = r.id AND booking_status <> 'cancelled'
                         AND kind = 'hotel' AND unit_minor IS NOT NULL AND unit_minor > pol.hotel_nightly_cap_minor * occupants)
             OR coalesce((SELECT sum(amount_minor) FROM public.trip_request_items WHERE trip_request_id = r.id
                          AND booking_status <> 'cancelled' AND kind = 'meals'), 0) > pol.meal_daily_minor * days;
    END IF;
    IF over AND coalesce(trim(p_over_policy_reason), '') = '' THEN
        RAISE EXCEPTION 'Some costs are over the company policy. Add a reason to submit.' USING ERRCODE = '23514';
    END IF;

    SELECT coalesce(sum(amount_minor), 0) INTO total FROM public.trip_request_items WHERE trip_request_id = r.id AND booking_status <> 'cancelled';
    PERFORM set_config('eventra.trip_workflow', 'on', true);
    UPDATE public.trip_requests SET status = 'submitted', version = version + 1, approver_id = sup, submitted_at = now(),
        decided_at = NULL, decision_note = NULL, total_minor = total, over_policy = over,
        over_policy_reason = CASE WHEN over THEN trim(p_over_policy_reason) END
    WHERE id = r.id;
    PERFORM set_config('eventra.trip_workflow', 'off', true);
    RETURN jsonb_build_object('status', 'submitted', 'version', r.version + 1, 'total_minor', total, 'over_policy', over, 'approver_id', sup);
END $$;

-- The supervisor (or, if none is reachable, a company administrator) decides.
-- The decision is for the version they looked at; a resubmission needs a new one.
CREATE FUNCTION public.decide_trip_request(p_trip uuid, p_version integer, p_decision text, p_note text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r public.trip_requests;
BEGIN
    IF p_decision NOT IN ('approved','rejected','returned') THEN RAISE EXCEPTION 'Unknown decision'; END IF;
    SELECT * INTO r FROM public.trip_requests WHERE id = p_trip FOR UPDATE;
    IF NOT FOUND OR r.organization_id IS DISTINCT FROM public.current_org_id() THEN RAISE EXCEPTION 'Trip request not found' USING ERRCODE = 'P0002'; END IF;
    IF r.traveler_id = auth.uid() THEN RAISE EXCEPTION 'You cannot decide on your own request' USING ERRCODE = '42501'; END IF;
    IF r.approver_id IS DISTINCT FROM auth.uid() AND NOT public.is_org_admin(r.organization_id) THEN
        RAISE EXCEPTION 'This request is waiting for someone else' USING ERRCODE = '42501';
    END IF;
    IF r.status <> 'submitted' THEN RAISE EXCEPTION 'This request is not waiting for a decision' USING ERRCODE = '40001'; END IF;
    IF r.version <> p_version THEN RAISE EXCEPTION 'The request changed since you opened it. Reload and review it again.' USING ERRCODE = '40001'; END IF;
    IF p_decision <> 'approved' AND coalesce(trim(p_note), '') = '' THEN
        RAISE EXCEPTION 'Say why, so the traveler knows what to change' USING ERRCODE = '23514';
    END IF;
    INSERT INTO public.trip_approvals (organization_id, trip_request_id, version, total_minor, currency, over_policy, approver_id, decision, note)
    VALUES (r.organization_id, r.id, r.version, r.total_minor, r.currency, r.over_policy, auth.uid(), p_decision, nullif(trim(p_note), ''));
    PERFORM set_config('eventra.trip_workflow', 'on', true);
    UPDATE public.trip_requests SET status = p_decision, decided_at = now(), decision_note = nullif(trim(p_note), ''),
        approver_id = coalesce(approver_id, auth.uid())
    WHERE id = r.id;
    PERFORM set_config('eventra.trip_workflow', 'off', true);
END $$;

-- The traveler takes a submitted or approved request back to change it.
-- Not once the payer has started booking: then it is cancelled instead.
CREATE FUNCTION public.withdraw_trip_request(p_trip uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r public.trip_requests;
BEGIN
    SELECT * INTO r FROM public.trip_requests WHERE id = p_trip FOR UPDATE;
    IF NOT FOUND OR r.organization_id IS DISTINCT FROM public.current_org_id() THEN RAISE EXCEPTION 'Trip request not found' USING ERRCODE = 'P0002'; END IF;
    IF r.traveler_id <> auth.uid() THEN RAISE EXCEPTION 'Only the traveler can withdraw this request' USING ERRCODE = '42501'; END IF;
    IF r.status IN ('booking','booked') OR EXISTS (SELECT 1 FROM public.trip_request_items WHERE trip_request_id = r.id AND booking_status IN ('booked','paid')) THEN
        RAISE EXCEPTION 'Booking has started. Ask the payer, or cancel the trip.' USING ERRCODE = '40001';
    END IF;
    IF r.status NOT IN ('submitted','approved') THEN RAISE EXCEPTION 'This request cannot be withdrawn now' USING ERRCODE = '40001'; END IF;
    PERFORM set_config('eventra.trip_workflow', 'on', true);
    UPDATE public.trip_requests SET status = 'draft', decided_at = NULL, decision_note = NULL WHERE id = r.id;
    PERFORM set_config('eventra.trip_workflow', 'off', true);
END $$;

-- Cancel a trip. Anything already booked or paid stays recorded for the payer.
CREATE FUNCTION public.cancel_trip_request(p_trip uuid, p_note text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r public.trip_requests;
BEGIN
    SELECT * INTO r FROM public.trip_requests WHERE id = p_trip FOR UPDATE;
    IF NOT FOUND OR r.organization_id IS DISTINCT FROM public.current_org_id() THEN RAISE EXCEPTION 'Trip request not found' USING ERRCODE = 'P0002'; END IF;
    IF r.traveler_id <> auth.uid() AND NOT public.is_org_admin(r.organization_id) THEN RAISE EXCEPTION 'Only the traveler or an administrator can cancel this trip' USING ERRCODE = '42501'; END IF;
    IF r.status = 'cancelled' THEN RETURN; END IF;
    PERFORM set_config('eventra.trip_workflow', 'on', true);
    UPDATE public.trip_requests SET status = 'cancelled', notes = CASE WHEN coalesce(trim(p_note), '') = '' THEN notes
        ELSE concat_ws(E'\n', notes, 'Cancelled: ' || trim(p_note)) END WHERE id = r.id;
    UPDATE public.trip_request_items SET booking_status = 'cancelled' WHERE trip_request_id = r.id AND booking_status = 'planned';
    PERFORM set_config('eventra.trip_workflow', 'off', true);
END $$;

-- The payer records a booking or payment for one cost of an approved trip.
CREATE FUNCTION public.record_trip_booking(p_item uuid, p_status text, p_actual_minor bigint DEFAULT NULL,
    p_confirmation text DEFAULT NULL, p_note text DEFAULT NULL) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    it public.trip_request_items;
    r public.trip_requests;
    next_status text;
BEGIN
    IF p_status NOT IN ('planned','booked','paid','cancelled') THEN RAISE EXCEPTION 'Unknown booking status'; END IF;
    IF p_actual_minor IS NOT NULL AND p_actual_minor < 0 THEN RAISE EXCEPTION 'Amounts cannot be negative' USING ERRCODE = '23514'; END IF;
    SELECT * INTO it FROM public.trip_request_items WHERE id = p_item FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Cost not found' USING ERRCODE = 'P0002'; END IF;
    SELECT * INTO r FROM public.trip_requests WHERE id = it.trip_request_id FOR UPDATE;
    IF r.organization_id IS DISTINCT FROM public.current_org_id() THEN RAISE EXCEPTION 'Cost not found' USING ERRCODE = 'P0002'; END IF;
    IF NOT public.is_org_payer(r.organization_id) AND NOT public.is_org_admin(r.organization_id) THEN
        RAISE EXCEPTION 'Only the company payer records bookings' USING ERRCODE = '42501';
    END IF;
    IF r.status NOT IN ('approved','booking','booked') THEN RAISE EXCEPTION 'Only approved trips are booked' USING ERRCODE = '40001'; END IF;
    IF p_status = 'paid' AND coalesce(p_actual_minor, it.actual_minor) IS NULL THEN
        RAISE EXCEPTION 'Enter the amount actually paid' USING ERRCODE = '23514';
    END IF;
    PERFORM set_config('eventra.trip_workflow', 'on', true);
    UPDATE public.trip_request_items SET booking_status = p_status,
        actual_minor = coalesce(p_actual_minor, actual_minor),
        confirmation_ref = coalesce(nullif(trim(p_confirmation), ''), confirmation_ref),
        booking_note = coalesce(nullif(trim(p_note), ''), booking_note),
        booked_by = CASE WHEN p_status IN ('booked','paid') THEN coalesce(booked_by, auth.uid()) ELSE booked_by END,
        booked_at = CASE WHEN p_status IN ('booked','paid') THEN coalesce(booked_at, now()) ELSE booked_at END,
        paid_at = CASE WHEN p_status = 'paid' THEN coalesce(paid_at, now()) WHEN p_status = 'planned' THEN NULL ELSE paid_at END
    WHERE id = it.id;
    next_status := CASE
        WHEN NOT EXISTS (SELECT 1 FROM public.trip_request_items WHERE trip_request_id = r.id AND booking_status = 'planned') THEN 'booked'
        WHEN EXISTS (SELECT 1 FROM public.trip_request_items WHERE trip_request_id = r.id AND booking_status IN ('booked','paid','cancelled')) THEN 'booking'
        ELSE 'approved' END;
    UPDATE public.trip_requests SET status = next_status WHERE id = r.id AND status <> next_status;
    PERFORM set_config('eventra.trip_workflow', 'off', true);
    RETURN next_status;
END $$;

REVOKE ALL ON FUNCTION public.submit_trip_request(uuid, text), public.decide_trip_request(uuid, integer, text, text),
    public.withdraw_trip_request(uuid), public.cancel_trip_request(uuid, text),
    public.record_trip_booking(uuid, text, bigint, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_trip_request(uuid, text), public.decide_trip_request(uuid, integer, text, text),
    public.withdraw_trip_request(uuid), public.cancel_trip_request(uuid, text),
    public.record_trip_booking(uuid, text, bigint, text, text) TO authenticated;

COMMIT;
