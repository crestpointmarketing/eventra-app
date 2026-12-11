-- Placeholder history for My Events, so the pages can be built and shown before
-- real attendees, lodging and reviews are entered. Not a migration: run by hand.
--
-- Everything here is invented and marked is_demo = true. Names end in "(demo)".
-- It only fills participations that have nothing yet, so it is safe to run twice
-- and never touches real rows.
--
-- Remove all of it:
--   DELETE FROM public.participation_attendees WHERE is_demo;
--   DELETE FROM public.participation_reviews WHERE is_demo;
--   DELETE FROM public.participation_costs WHERE is_demo;

BEGIN;

CREATE TEMP TABLE demo_active ON COMMIT DROP AS
SELECT p.id AS participation_id, e.id AS edition_id, e.start_date, e.end_date,
       (e.end_date IS NOT NULL AND e.end_date < current_date) OR e.year < extract(year FROM current_date) AS is_past,
       row_number() OVER (ORDER BY e.year, e.name) AS rn,
       (SELECT id FROM public.organizations ORDER BY created_at LIMIT 1) AS organization_id
FROM public.company_participations p
JOIN public.event_editions e ON e.id = p.edition_id
WHERE p.participation_type IN ('exhibitor','sponsor','attendee','speaker');

-- One to three people per event.
INSERT INTO public.participation_attendees (organization_id, participation_id, name, role, status, is_demo)
SELECT a.organization_id, a.participation_id, person.name, person.role,
       CASE WHEN a.is_past THEN 'attended' ELSE 'planned' END, true
FROM demo_active a
JOIN (VALUES (1, 'Alex Rivera (demo)', 'owner'), (2, 'Jordan Lee (demo)', 'booth_staff'), (3, 'Sam Patel (demo)', 'attendee')) AS person(n, name, role)
  ON person.n <= 1 + (a.rn % 3)
WHERE NOT EXISTS (SELECT 1 FROM public.participation_attendees x WHERE x.participation_id = a.participation_id);

-- Each demo person stays from the night before to the morning after, at the
-- first official hotel in the library when there is one.
INSERT INTO public.attendee_stays (organization_id, attendee_id, hotel_name, edition_hotel_id, check_in, check_out, nightly_rate_minor, total_minor, is_demo)
SELECT a.organization_id, t.id, coalesce(h.name, 'Conference Hotel (demo)'), h.id,
       a.start_date - 1, coalesce(a.end_date, a.start_date) + 1,
       rate.minor,
       CASE WHEN a.start_date IS NOT NULL THEN rate.minor * (coalesce(a.end_date, a.start_date) + 1 - (a.start_date - 1)) END,
       true
FROM public.participation_attendees t
JOIN demo_active a ON a.participation_id = t.participation_id
CROSS JOIN LATERAL (SELECT (18900 + (a.rn % 4) * 2500)::bigint AS minor) rate
LEFT JOIN LATERAL (SELECT id, name FROM public.edition_hotels WHERE edition_id = a.edition_id ORDER BY sort_order, name LIMIT 1) h ON true
WHERE t.is_demo AND NOT EXISTS (SELECT 1 FROM public.attendee_stays s WHERE s.attendee_id = t.id);

-- A review for events that are over.
INSERT INTO public.participation_reviews (organization_id, participation_id, rating, go_again, leads_captured, meetings_held, went_well, to_improve, summary, is_demo)
SELECT a.organization_id, a.participation_id, 3 + (a.rn % 3),
       (ARRAY['yes','maybe','yes','no'])[1 + (a.rn % 4)], 15 + (a.rn * 7) % 60, 3 + (a.rn % 8),
       'Demo data: steady booth traffic on day one; two partner introductions.',
       'Demo data: book hotels earlier; bring a second person for booth cover.',
       'Demo data: placeholder review, replace with the real one.', true
FROM demo_active a
WHERE a.is_past AND NOT EXISTS (SELECT 1 FROM public.participation_reviews r WHERE r.participation_id = a.participation_id);

-- A cost line where none was recorded.
INSERT INTO public.participation_costs (participation_id, item, amount, payment_status, notes, is_demo)
SELECT a.participation_id, 'Participation fee (demo)', 2500 + (a.rn % 5) * 1500, 'unknown', 'Demo data: placeholder amount.', true
FROM demo_active a
WHERE NOT EXISTS (SELECT 1 FROM public.participation_costs c WHERE c.participation_id = a.participation_id);

COMMIT;
