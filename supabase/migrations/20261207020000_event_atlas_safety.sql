BEGIN;

-- Historical participations often have no recorded owner; do not require one.
ALTER TABLE public.company_participations DROP CONSTRAINT company_participations_check;

-- Deleting an edition (or its series) must never silently remove the
-- company's participation history and costs: block it instead.
ALTER TABLE public.company_participations
    DROP CONSTRAINT company_participations_edition_id_fkey,
    ADD CONSTRAINT company_participations_edition_id_fkey
        FOREIGN KEY (edition_id) REFERENCES public.event_editions(id) ON DELETE RESTRICT;

-- One Eventra event maps to at most one edition.
DROP INDEX public.event_editions_legacy;
CREATE UNIQUE INDEX event_editions_legacy ON public.event_editions (legacy_event_id) WHERE legacy_event_id IS NOT NULL;

COMMIT;
