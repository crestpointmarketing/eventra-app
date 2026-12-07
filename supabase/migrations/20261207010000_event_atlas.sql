BEGIN;

-- Event atlas: everything known about an event, kept apart from whether the
-- company takes part. Atlas tables hold facts about events; company_* tables
-- hold the team's own participation, costs and judgements.
-- Required fields ("must have") stay nullable so a partly crawled edition can
-- be stored; atlas_missing_required lists what still has to be filled in.

-- ---------------------------------------------------------------- atlas ----

CREATE TABLE public.event_series (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    series_key text UNIQUE CHECK (length(series_key) BETWEEN 1 AND 300),
    name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 300),
    aliases text[] NOT NULL DEFAULT '{}',
    organizer text,
    website_url text,
    frequency text CHECK (frequency IN ('annual','biennial','irregular')),
    format text CHECK (format IN ('expo','conference','summit','academic','online','hybrid')),
    categories text[] NOT NULL DEFAULT '{}',
    description text,
    founded_year integer CHECK (founded_year BETWEEN 1800 AND 2200),
    social_links jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(social_links) = 'object'),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX event_series_name ON public.event_series (lower(name));

CREATE TABLE public.event_editions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    series_id uuid NOT NULL REFERENCES public.event_series(id) ON DELETE CASCADE,
    edition_key text UNIQUE CHECK (length(edition_key) BETWEEN 1 AND 400),
    name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 300),
    year integer NOT NULL CHECK (year BETWEEN 1990 AND 2200),
    start_date date,
    end_date date,
    date_precision text NOT NULL DEFAULT 'tba' CHECK (date_precision IN ('exact','month','tba')),
    city text,
    country text,
    venue text,
    venue_address text,
    attendance_mode text CHECK (attendance_mode IN ('in_person','online','hybrid')),
    status text CHECK (status IN ('announced','tba','cancelled','completed')),
    accepts_exhibitors boolean,
    accepts_sponsors boolean,
    edition_url text,
    expo_hours text,
    timezone text,
    legacy_event_id uuid REFERENCES public.events(id) ON DELETE SET NULL,
    last_crawled_at timestamptz,
    next_crawl_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (series_id, name),
    CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date)
);
CREATE INDEX event_editions_series ON public.event_editions (series_id, year DESC);
CREATE INDEX event_editions_start ON public.event_editions (start_date);
CREATE INDEX event_editions_crawl ON public.event_editions (next_crawl_at) WHERE status IS DISTINCT FROM 'cancelled';
CREATE INDEX event_editions_legacy ON public.event_editions (legacy_event_id) WHERE legacy_event_id IS NOT NULL;

CREATE TABLE public.edition_audience (
    edition_id uuid PRIMARY KEY REFERENCES public.event_editions(id) ON DELETE CASCADE,
    expected_attendees integer CHECK (expected_attendees >= 0),
    actual_attendees integer CHECK (actual_attendees >= 0),
    exhibitor_count integer CHECK (exhibitor_count >= 0),
    speaker_count integer CHECK (speaker_count >= 0),
    track_count integer CHECK (track_count >= 0),
    job_levels jsonb CHECK (job_levels IS NULL OR jsonb_typeof(job_levels) = 'object'),
    industries jsonb CHECK (industries IS NULL OR jsonb_typeof(industries) = 'object'),
    company_sizes jsonb CHECK (company_sizes IS NULL OR jsonb_typeof(company_sizes) = 'object'),
    regions jsonb CHECK (regions IS NULL OR jsonb_typeof(regions) = 'object'),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.sponsor_packages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    edition_id uuid NOT NULL REFERENCES public.event_editions(id) ON DELETE CASCADE,
    name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 200),
    package_type text NOT NULL CHECK (package_type IN ('booth','sponsorship','speaking','naming','other')),
    price numeric(12,2) CHECK (price >= 0),
    currency char(3) CHECK (currency ~ '^[A-Z]{3}$'),
    booth_size text,
    benefits text[] NOT NULL DEFAULT '{}',
    quantity integer CHECK (quantity >= 0),
    remaining integer CHECK (remaining >= 0),
    sold_out boolean,
    early_price numeric(12,2) CHECK (early_price >= 0),
    early_deadline date,
    sort_order integer NOT NULL DEFAULT 0,
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (price IS NULL OR currency IS NOT NULL)
);
CREATE INDEX sponsor_packages_edition ON public.sponsor_packages (edition_id, sort_order);

CREATE TABLE public.edition_deadlines (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    edition_id uuid NOT NULL REFERENCES public.event_editions(id) ON DELETE CASCADE,
    deadline_type text NOT NULL CHECK (deadline_type IN (
        'booth_application','sponsorship','cfp','early_bird','hotel_block','exhibitor_listing',
        'utilities_order','warehouse_receiving','venue_shipping','move_in','move_out','other')),
    label text,
    due_date date NOT NULL,
    notes text,
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX edition_deadlines_due ON public.edition_deadlines (due_date);
CREATE INDEX edition_deadlines_edition ON public.edition_deadlines (edition_id);

CREATE TABLE public.ticket_types (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    edition_id uuid NOT NULL REFERENCES public.event_editions(id) ON DELETE CASCADE,
    name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 200),
    price numeric(12,2) CHECK (price >= 0),
    currency char(3) CHECK (currency ~ '^[A-Z]{3}$'),
    includes text,
    sales_end date,
    CHECK (price IS NULL OR currency IS NOT NULL)
);
CREATE INDEX ticket_types_edition ON public.ticket_types (edition_id);

CREATE TABLE public.edition_exhibitors (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    edition_id uuid NOT NULL REFERENCES public.event_editions(id) ON DELETE CASCADE,
    company_name text NOT NULL CHECK (length(trim(company_name)) BETWEEN 1 AND 300),
    is_sponsor boolean NOT NULL DEFAULT false,
    tier text,
    booth_number text,
    website_url text
);
CREATE UNIQUE INDEX edition_exhibitors_unique ON public.edition_exhibitors (edition_id, lower(company_name));
CREATE INDEX edition_exhibitors_company ON public.edition_exhibitors (lower(company_name));

CREATE TABLE public.edition_speakers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    edition_id uuid NOT NULL REFERENCES public.event_editions(id) ON DELETE CASCADE,
    name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 200),
    company text,
    title text,
    talk_title text,
    is_keynote boolean NOT NULL DEFAULT false
);
CREATE INDEX edition_speakers_edition ON public.edition_speakers (edition_id);

CREATE TABLE public.edition_sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    edition_id uuid NOT NULL REFERENCES public.event_editions(id) ON DELETE CASCADE,
    title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 500),
    starts_at timestamptz NOT NULL,
    ends_at timestamptz CHECK (ends_at IS NULL OR ends_at >= starts_at),
    track text,
    topic text,
    speakers text[] NOT NULL DEFAULT '{}'
);
CREATE INDEX edition_sessions_edition ON public.edition_sessions (edition_id, starts_at);

-- Organizer staff. Internal only: never exposed outside the team.
CREATE TABLE public.organizer_contacts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    series_id uuid REFERENCES public.event_series(id) ON DELETE CASCADE,
    edition_id uuid REFERENCES public.event_editions(id) ON DELETE CASCADE,
    name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 200),
    role text NOT NULL CHECK (role IN ('sales','sponsorship','exhibits','finance','media','other')),
    title text,
    email text,
    phone text,
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (series_id IS NOT NULL OR edition_id IS NOT NULL)
);
CREATE INDEX organizer_contacts_series ON public.organizer_contacts (series_id);
CREATE INDEX organizer_contacts_edition ON public.organizer_contacts (edition_id);

CREATE TABLE public.edition_logistics (
    edition_id uuid PRIMARY KEY REFERENCES public.event_editions(id) ON DELETE CASCADE,
    service_contractors text[] NOT NULL DEFAULT '{}',
    shipping_notes text,
    warehouse_address text,
    venue_shipping_address text,
    booth_inclusions text,
    price_list jsonb CHECK (price_list IS NULL OR jsonb_typeof(price_list) IN ('object','array')),
    lead_capture_method text,
    hotel_notes text,
    travel_notes text,
    venue_rules text,
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- Where every value came from. Uploaded files are internal; crawled pages public.
CREATE TABLE public.sources (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    source_type text NOT NULL CHECK (source_type IN (
        'official_site','prospectus','exhibitor_manual','organizer_email','listing_site','manual','upload_other')),
    url text,
    storage_path text,
    title text,
    visibility text NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','internal')),
    content_hash text,
    fetched_at timestamptz,
    uploaded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (url IS NOT NULL OR storage_path IS NOT NULL OR source_type = 'manual'),
    CHECK (storage_path IS NULL OR visibility = 'internal')
);
CREATE INDEX sources_url ON public.sources (url) WHERE url IS NOT NULL;

CREATE TABLE public.edition_documents (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    edition_id uuid NOT NULL REFERENCES public.event_editions(id) ON DELETE CASCADE,
    source_id uuid NOT NULL REFERENCES public.sources(id) ON DELETE CASCADE,
    doc_type text NOT NULL CHECK (doc_type IN (
        'prospectus','exhibitor_manual','order_form','floor_plan','deadline_list','media_kit',
        'past_report','organizer_email','contract','invoice','other')),
    title text,
    parse_status text NOT NULL DEFAULT 'pending' CHECK (parse_status IN ('pending','parsing','review','done','failed')),
    parse_error text,
    uploaded_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX edition_documents_edition ON public.edition_documents (edition_id, created_at DESC);
CREATE INDEX edition_documents_parse ON public.edition_documents (parse_status) WHERE parse_status IN ('pending','parsing');

CREATE TABLE public.edition_news (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    edition_id uuid NOT NULL REFERENCES public.event_editions(id) ON DELETE CASCADE,
    title text NOT NULL,
    url text,
    published_at date,
    summary text,
    source_id uuid REFERENCES public.sources(id) ON DELETE SET NULL
);
CREATE INDEX edition_news_edition ON public.edition_news (edition_id, published_at DESC);

-- One row per extracted value, with its quote. is_current marks the value shown.
CREATE TABLE public.edition_facts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    edition_id uuid NOT NULL REFERENCES public.event_editions(id) ON DELETE CASCADE,
    field_key text NOT NULL CHECK (length(field_key) BETWEEN 1 AND 100),
    value jsonb NOT NULL,
    source_id uuid REFERENCES public.sources(id) ON DELETE SET NULL,
    quote text,
    page integer CHECK (page > 0),
    confidence numeric(3,2) CHECK (confidence BETWEEN 0 AND 1),
    is_current boolean NOT NULL DEFAULT true,
    extracted_at timestamptz NOT NULL DEFAULT now(),
    verified_at timestamptz,
    verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);
CREATE INDEX edition_facts_current ON public.edition_facts (edition_id, field_key) WHERE is_current;
CREATE INDEX edition_facts_source ON public.edition_facts (source_id);

CREATE TABLE public.edition_changes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    edition_id uuid NOT NULL REFERENCES public.event_editions(id) ON DELETE CASCADE,
    field_key text NOT NULL,
    old_value jsonb,
    new_value jsonb,
    source_id uuid REFERENCES public.sources(id) ON DELETE SET NULL,
    severity text NOT NULL DEFAULT 'medium' CHECK (severity IN ('low','medium','high')),
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','dismissed')),
    detected_at timestamptz NOT NULL DEFAULT now(),
    reviewed_at timestamptz,
    reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);
CREATE INDEX edition_changes_pending ON public.edition_changes (detected_at DESC) WHERE status = 'pending';
CREATE INDEX edition_changes_edition ON public.edition_changes (edition_id);

-- -------------------------------------------------------------- company ----

CREATE TABLE public.company_participations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    edition_id uuid NOT NULL UNIQUE REFERENCES public.event_editions(id) ON DELETE CASCADE,
    participation_type text NOT NULL CHECK (participation_type IN (
        'watching','exhibitor','sponsor','attendee','speaker','declined','withdrawn','not_pursued')),
    stage text NOT NULL DEFAULT 'initial' CHECK (stage IN ('initial','pending','contracted','paid','completed')),
    owner_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    owner_names text,
    package_name text,
    booth_number text,
    outcome text,
    lead_capture_method text,
    decision_notes text,
    relevance_score smallint CHECK (relevance_score BETWEEN 0 AND 100),
    event_id uuid UNIQUE REFERENCES public.events(id) ON DELETE SET NULL,
    created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (owner_id IS NOT NULL OR owner_names IS NOT NULL OR participation_type IN ('watching','not_pursued'))
);
CREATE INDEX company_participations_type ON public.company_participations (participation_type, stage);

CREATE TABLE public.participation_costs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    participation_id uuid NOT NULL REFERENCES public.company_participations(id) ON DELETE CASCADE,
    item text NOT NULL CHECK (length(trim(item)) BETWEEN 1 AND 300),
    amount numeric(12,2) NOT NULL CHECK (amount >= 0),
    currency char(3) NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),
    vendor text,
    contract_status text,
    payment_status text NOT NULL DEFAULT 'unknown' CHECK (payment_status IN ('unpaid','partial','paid','unknown')),
    invoice_number text,
    document_id uuid REFERENCES public.edition_documents(id) ON DELETE SET NULL,
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX participation_costs_participation ON public.participation_costs (participation_id);

-- The team's own view of other companies seen in exhibitor lists.
CREATE TABLE public.company_watchlist (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    company_name text NOT NULL CHECK (length(trim(company_name)) BETWEEN 1 AND 300),
    tag text NOT NULL CHECK (tag IN ('competitor','target_customer','partner')),
    notes text,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX company_watchlist_unique ON public.company_watchlist (lower(company_name), tag);

-- ------------------------------------------------------------ triggers -----

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['event_series','event_editions','edition_audience','sponsor_packages',
        'edition_deadlines','organizer_contacts','edition_logistics','edition_documents',
        'company_participations','participation_costs']
    LOOP
        EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()',
            t || '_updated_at', t);
    END LOOP;
END $$;

-- ---------------------------------------------------------------- access ---
-- Members read and write; only administrators delete. Workers use service_role.

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['event_series','event_editions','edition_audience','sponsor_packages',
        'edition_deadlines','ticket_types','edition_exhibitors','edition_speakers','edition_sessions',
        'organizer_contacts','edition_logistics','sources','edition_documents','edition_news',
        'edition_facts','edition_changes','company_participations','participation_costs','company_watchlist']
    LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
        EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
        EXECUTE format('CREATE POLICY member_read ON public.%I FOR SELECT TO authenticated USING (public.is_eventra_member())', t);
        EXECUTE format('CREATE POLICY member_insert ON public.%I FOR INSERT TO authenticated WITH CHECK (public.is_eventra_member())', t);
        EXECUTE format('CREATE POLICY member_update ON public.%I FOR UPDATE TO authenticated USING (public.is_eventra_member()) WITH CHECK (public.is_eventra_member())', t);
        EXECUTE format('CREATE POLICY admin_delete ON public.%I FOR DELETE TO authenticated USING (public.is_eventra_admin())', t);
    END LOOP;
END $$;

-- Required ("must have") fields still missing, per edition.
CREATE VIEW public.atlas_missing_required WITH (security_invoker = true) AS
SELECT e.id AS edition_id, s.id AS series_id, e.name,
    array_remove(ARRAY[
        CASE WHEN s.organizer IS NULL THEN 'organizer' END,
        CASE WHEN s.website_url IS NULL THEN 'website_url' END,
        CASE WHEN s.frequency IS NULL THEN 'frequency' END,
        CASE WHEN s.format IS NULL THEN 'format' END,
        CASE WHEN cardinality(s.categories) = 0 THEN 'categories' END,
        CASE WHEN s.description IS NULL THEN 'description' END,
        CASE WHEN e.date_precision <> 'tba' AND e.start_date IS NULL THEN 'start_date' END,
        CASE WHEN e.date_precision = 'exact' AND e.end_date IS NULL THEN 'end_date' END,
        CASE WHEN e.attendance_mode IS DISTINCT FROM 'online' AND (e.city IS NULL OR e.country IS NULL) THEN 'location' END,
        CASE WHEN e.attendance_mode IS DISTINCT FROM 'online' AND e.venue IS NULL THEN 'venue' END,
        CASE WHEN e.attendance_mode IS NULL THEN 'attendance_mode' END,
        CASE WHEN e.status IS NULL THEN 'status' END,
        CASE WHEN e.accepts_exhibitors IS NULL THEN 'accepts_exhibitors' END,
        CASE WHEN e.accepts_sponsors IS NULL THEN 'accepts_sponsors' END
    ], NULL) AS missing
FROM public.event_editions e
JOIN public.event_series s ON s.id = e.series_id;
REVOKE ALL ON public.atlas_missing_required FROM anon, authenticated;
GRANT SELECT ON public.atlas_missing_required TO authenticated, service_role;

COMMIT;
