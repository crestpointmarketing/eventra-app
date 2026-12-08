BEGIN;

-- Company Intelligence was saved per user, so each member had their own idea of
-- what the company sells and AI features read whichever profile the caller had.
-- It is now one profile per company, shared by its members; user_id records
-- who last changed it. (No profiles existed when this ran.)

ALTER TABLE public.company_intelligence DROP CONSTRAINT IF EXISTS unique_user_intelligence;
ALTER TABLE public.company_intelligence ADD COLUMN organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE;
UPDATE public.company_intelligence ci SET organization_id = m.organization_id
FROM public.eventra_members m WHERE m.user_id = ci.user_id;
-- Profiles of people who are not members of any company cannot be attributed; keep the newest per company only.
DELETE FROM public.company_intelligence WHERE organization_id IS NULL;
DELETE FROM public.company_intelligence ci USING public.company_intelligence newer
WHERE ci.organization_id = newer.organization_id AND (ci.updated_at, ci.id) < (newer.updated_at, newer.id);
ALTER TABLE public.company_intelligence ALTER COLUMN organization_id SET NOT NULL;
CREATE UNIQUE INDEX company_intelligence_org ON public.company_intelligence (organization_id);
COMMENT ON COLUMN public.company_intelligence.user_id IS 'Member who last changed the profile';

CREATE FUNCTION public.guard_company_intelligence() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF auth.uid() IS NULL THEN RETURN NEW; END IF;
    NEW.organization_id := CASE WHEN TG_OP = 'UPDATE' THEN OLD.organization_id ELSE public.current_org_id() END;
    IF NEW.organization_id IS NULL THEN RAISE EXCEPTION 'Membership required' USING ERRCODE = '42501'; END IF;
    NEW.user_id := auth.uid();
    RETURN NEW;
END $$;
CREATE TRIGGER company_intelligence_guard BEFORE INSERT OR UPDATE ON public.company_intelligence
    FOR EACH ROW EXECUTE FUNCTION public.guard_company_intelligence();

DROP POLICY IF EXISTS users_select_own ON public.company_intelligence;
DROP POLICY IF EXISTS users_insert_own ON public.company_intelligence;
DROP POLICY IF EXISTS users_update_own ON public.company_intelligence;
DROP POLICY IF EXISTS users_delete_own ON public.company_intelligence;
CREATE POLICY org_read ON public.company_intelligence FOR SELECT TO authenticated USING (organization_id = public.current_org_id());
CREATE POLICY org_insert ON public.company_intelligence FOR INSERT TO authenticated WITH CHECK (organization_id = public.current_org_id());
CREATE POLICY org_update ON public.company_intelligence FOR UPDATE TO authenticated
    USING (organization_id = public.current_org_id()) WITH CHECK (organization_id = public.current_org_id());
CREATE POLICY org_admin_delete ON public.company_intelligence FOR DELETE TO authenticated USING (public.is_org_admin(organization_id));

COMMIT;
