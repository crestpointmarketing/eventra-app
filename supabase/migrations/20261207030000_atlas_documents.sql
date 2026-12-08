BEGIN;

-- Organizer documents (prospectus, exhibitor manual, order forms, emails).
-- Private: members read and upload; only administrators remove files.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('atlas-documents', 'atlas-documents', false, 26214400, ARRAY[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/plain', 'text/csv', 'message/rfc822',
    'image/png', 'image/jpeg', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE POLICY atlas_documents_read ON storage.objects FOR SELECT TO authenticated
    USING (bucket_id = 'atlas-documents' AND public.is_eventra_member());
CREATE POLICY atlas_documents_insert ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'atlas-documents' AND public.is_eventra_member());
CREATE POLICY atlas_documents_delete ON storage.objects FOR DELETE TO authenticated
    USING (bucket_id = 'atlas-documents' AND public.is_eventra_admin());

-- What the parser proposed, kept until a person accepts or discards it.
ALTER TABLE public.edition_documents
    ADD COLUMN mime_type text,
    ADD COLUMN file_size bigint CHECK (file_size >= 0),
    ADD COLUMN extraction jsonb CHECK (extraction IS NULL OR (jsonb_typeof(extraction) = 'object' AND pg_column_size(extraction) <= 524288)),
    ADD COLUMN extracted_at timestamptz,
    ADD COLUMN reviewed_at timestamptz,
    ADD COLUMN reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

-- Spot the same file uploaded twice.
CREATE INDEX sources_content_hash ON public.sources (content_hash) WHERE content_hash IS NOT NULL;

-- Writes the values a person accepted from a parsed document, all or nothing, once.
-- Runs as the caller, so row-level security still applies to every write.
CREATE FUNCTION public.apply_atlas_document(p_document uuid, p jsonb) RETURNS void
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    doc public.edition_documents;
    ed jsonb := coalesce(p->'edition', '{}');
    au jsonb := coalesce(p->'audience', '{}');
    lo jsonb := coalesce(p->'logistics', '{}');
BEGIN
    IF NOT public.is_eventra_member() THEN RAISE EXCEPTION 'Membership required' USING ERRCODE = '42501'; END IF;
    SELECT * INTO doc FROM public.edition_documents WHERE id = p_document FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Document not found'; END IF;
    IF doc.parse_status <> 'review' THEN RAISE EXCEPTION 'This document is not waiting for review' USING ERRCODE = '40001'; END IF;

    IF ed <> '{}' THEN
        UPDATE public.event_editions SET
            start_date = CASE WHEN ed ? 'start_date' THEN (ed->>'start_date')::date ELSE start_date END,
            end_date = CASE WHEN ed ? 'end_date' THEN (ed->>'end_date')::date
                            WHEN ed ? 'start_date' AND end_date < (ed->>'start_date')::date THEN NULL
                            ELSE end_date END,
            date_precision = CASE WHEN ed ? 'start_date' THEN 'exact' ELSE date_precision END,
            status = CASE WHEN ed ? 'start_date' AND status = 'tba' THEN 'announced' ELSE status END,
            city = CASE WHEN ed ? 'city' THEN ed->>'city' ELSE city END,
            country = CASE WHEN ed ? 'country' THEN ed->>'country' ELSE country END,
            venue = CASE WHEN ed ? 'venue' THEN ed->>'venue' ELSE venue END,
            venue_address = CASE WHEN ed ? 'venue_address' THEN ed->>'venue_address' ELSE venue_address END,
            expo_hours = CASE WHEN ed ? 'expo_hours' THEN ed->>'expo_hours' ELSE expo_hours END
        WHERE id = doc.edition_id;
    END IF;

    IF au <> '{}' THEN
        INSERT INTO public.edition_audience (edition_id) VALUES (doc.edition_id) ON CONFLICT (edition_id) DO NOTHING;
        UPDATE public.edition_audience SET
            expected_attendees = CASE WHEN au ? 'expected_attendees' THEN (au->>'expected_attendees')::integer ELSE expected_attendees END,
            exhibitor_count = CASE WHEN au ? 'exhibitor_count' THEN (au->>'exhibitor_count')::integer ELSE exhibitor_count END,
            speaker_count = CASE WHEN au ? 'speaker_count' THEN (au->>'speaker_count')::integer ELSE speaker_count END,
            track_count = CASE WHEN au ? 'track_count' THEN (au->>'track_count')::integer ELSE track_count END,
            job_levels = CASE WHEN au ? 'job_levels' THEN au->'job_levels' ELSE job_levels END,
            industries = CASE WHEN au ? 'industries' THEN au->'industries' ELSE industries END,
            company_sizes = CASE WHEN au ? 'company_sizes' THEN au->'company_sizes' ELSE company_sizes END,
            regions = CASE WHEN au ? 'regions' THEN au->'regions' ELSE regions END
        WHERE edition_id = doc.edition_id;
    END IF;

    IF lo <> '{}' THEN
        INSERT INTO public.edition_logistics (edition_id) VALUES (doc.edition_id) ON CONFLICT (edition_id) DO NOTHING;
        UPDATE public.edition_logistics SET
            service_contractors = CASE WHEN lo ? 'service_contractors' THEN ARRAY(SELECT jsonb_array_elements_text(lo->'service_contractors')) ELSE service_contractors END,
            shipping_notes = CASE WHEN lo ? 'shipping_notes' THEN lo->>'shipping_notes' ELSE shipping_notes END,
            warehouse_address = CASE WHEN lo ? 'warehouse_address' THEN lo->>'warehouse_address' ELSE warehouse_address END,
            venue_shipping_address = CASE WHEN lo ? 'venue_shipping_address' THEN lo->>'venue_shipping_address' ELSE venue_shipping_address END,
            booth_inclusions = CASE WHEN lo ? 'booth_inclusions' THEN lo->>'booth_inclusions' ELSE booth_inclusions END,
            lead_capture_method = CASE WHEN lo ? 'lead_capture_method' THEN lo->>'lead_capture_method' ELSE lead_capture_method END,
            hotel_notes = CASE WHEN lo ? 'hotel_notes' THEN lo->>'hotel_notes' ELSE hotel_notes END,
            venue_rules = CASE WHEN lo ? 'venue_rules' THEN lo->>'venue_rules' ELSE venue_rules END
        WHERE edition_id = doc.edition_id;
    END IF;

    -- Evidence: the accepted values become current, earlier ones stay as history.
    UPDATE public.edition_facts SET is_current = false
    WHERE edition_id = doc.edition_id AND is_current
      AND field_key IN (SELECT f->>'field_key' FROM jsonb_array_elements(coalesce(p->'facts', '[]')) f);
    INSERT INTO public.edition_facts (edition_id, field_key, value, source_id, quote, page, verified_at, verified_by)
    SELECT doc.edition_id, f->>'field_key', f->'value', doc.source_id, f->>'quote', (f->>'page')::integer, now(), auth.uid()
    FROM jsonb_array_elements(coalesce(p->'facts', '[]')) f;

    INSERT INTO public.sponsor_packages (edition_id, name, package_type, price, currency, booth_size, benefits, quantity, sold_out, early_price, early_deadline)
    SELECT doc.edition_id, x->>'name', x->>'package_type', (x->>'price')::numeric, x->>'currency', x->>'booth_size',
           ARRAY(SELECT jsonb_array_elements_text(coalesce(x->'benefits', '[]'))), (x->>'quantity')::integer, (x->>'sold_out')::boolean,
           (x->>'early_price')::numeric, (x->>'early_deadline')::date
    FROM jsonb_array_elements(coalesce(p->'packages', '[]')) x;

    INSERT INTO public.edition_deadlines (edition_id, deadline_type, label, due_date)
    SELECT doc.edition_id, x->>'deadline_type', x->>'label', (x->>'due_date')::date
    FROM jsonb_array_elements(coalesce(p->'deadlines', '[]')) x;

    INSERT INTO public.ticket_types (edition_id, name, price, currency, includes)
    SELECT doc.edition_id, x->>'name', (x->>'price')::numeric, x->>'currency', x->>'includes'
    FROM jsonb_array_elements(coalesce(p->'tickets', '[]')) x;

    INSERT INTO public.organizer_contacts (edition_id, name, role, title, email, phone)
    SELECT doc.edition_id, x->>'name', x->>'role', x->>'title', x->>'email', x->>'phone'
    FROM jsonb_array_elements(coalesce(p->'contacts', '[]')) x;

    UPDATE public.edition_documents SET parse_status = 'done', reviewed_at = now(), reviewed_by = auth.uid() WHERE id = p_document;
END $$;
REVOKE ALL ON FUNCTION public.apply_atlas_document(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_atlas_document(uuid, jsonb) TO authenticated;

COMMIT;
