BEGIN;

-- Member management from the app. Until now a person was given access, made an
-- administrator or removed only by running SQL. Three functions do that for a
-- company's own administrators; the table itself stays closed to direct writes.
--
-- A person must sign up and confirm their email first: access is given to an
-- existing account, never to an address nobody has proved they own.

CREATE FUNCTION public.add_org_member(p_email text, p_role text DEFAULT 'member', p_supervisor uuid DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    org uuid := public.current_org_id();
    target uuid;
    confirmed boolean;
    found integer;
    current_org uuid;
BEGIN
    IF org IS NULL OR NOT public.is_org_admin(org) THEN
        RAISE EXCEPTION 'Only an administrator can add members' USING ERRCODE = '42501';
    END IF;
    IF p_role IS NULL OR p_role NOT IN ('member', 'admin') THEN
        RAISE EXCEPTION 'The role must be member or admin' USING ERRCODE = '23514';
    END IF;
    IF p_email IS NULL OR trim(p_email) !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
        RAISE EXCEPTION 'Enter a full email address' USING ERRCODE = '23514';
    END IF;

    SELECT count(*), (array_agg(id))[1], bool_and(email_confirmed_at IS NOT NULL)
      INTO found, target, confirmed
      FROM auth.users WHERE lower(email) = lower(trim(p_email));
    IF found = 0 THEN
        RAISE EXCEPTION 'No Eventra account uses this email yet. Ask them to sign up first, then add them here.' USING ERRCODE = 'P0002';
    END IF;
    IF found > 1 THEN
        RAISE EXCEPTION 'More than one account uses this email. Contact support.' USING ERRCODE = 'P0001';
    END IF;
    IF NOT confirmed THEN
        RAISE EXCEPTION 'This account has not confirmed its email yet. Ask them to open the confirmation email, then add them here.' USING ERRCODE = 'P0001';
    END IF;

    SELECT organization_id INTO current_org FROM public.eventra_members WHERE user_id = target;
    IF current_org = org THEN
        RAISE EXCEPTION 'This person is already a member' USING ERRCODE = 'P0001';
    ELSIF current_org IS NOT NULL THEN
        RAISE EXCEPTION 'This account is already in use and cannot be added' USING ERRCODE = 'P0001';
    END IF;
    IF p_supervisor IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.eventra_members WHERE user_id = p_supervisor AND organization_id = org) THEN
        RAISE EXCEPTION 'The supervisor must be a member of the same company' USING ERRCODE = '23514';
    END IF;

    INSERT INTO public.eventra_members (user_id, role, organization_id) VALUES (target, p_role, org);
    -- Settings left from an earlier membership do not carry over.
    DELETE FROM public.member_settings WHERE user_id = target;
    IF p_supervisor IS NOT NULL THEN
        INSERT INTO public.member_settings (user_id, organization_id, supervisor_user_id) VALUES (target, org, p_supervisor);
    END IF;
    RETURN target;
END $$;

-- A company always keeps at least one administrator.
CREATE FUNCTION public.set_org_member_role(p_user uuid, p_role text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    org uuid := public.current_org_id();
    old_role text;
BEGIN
    IF org IS NULL OR NOT public.is_org_admin(org) THEN
        RAISE EXCEPTION 'Only an administrator can change roles' USING ERRCODE = '42501';
    END IF;
    IF p_role IS NULL OR p_role NOT IN ('member', 'admin') THEN
        RAISE EXCEPTION 'The role must be member or admin' USING ERRCODE = '23514';
    END IF;
    -- Lock the company's members so two administrators cannot demote each other at once.
    PERFORM 1 FROM public.eventra_members WHERE organization_id = org FOR UPDATE;
    SELECT role INTO old_role FROM public.eventra_members WHERE user_id = p_user AND organization_id = org;
    IF old_role IS NULL THEN
        RAISE EXCEPTION 'Member not found' USING ERRCODE = 'P0002';
    END IF;
    IF old_role = 'admin' AND p_role = 'member'
       AND (SELECT count(*) FROM public.eventra_members WHERE organization_id = org AND role = 'admin') = 1 THEN
        RAISE EXCEPTION 'A company needs at least one administrator. Make someone else an administrator first.' USING ERRCODE = 'P0001';
    END IF;
    UPDATE public.eventra_members SET role = p_role WHERE user_id = p_user AND organization_id = org;
END $$;

-- Removing a member takes away access only. What they created stays, and their
-- account is not deleted. People they supervised are left without a supervisor.
CREATE FUNCTION public.remove_org_member(p_user uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE org uuid := public.current_org_id();
BEGIN
    IF org IS NULL OR NOT public.is_org_admin(org) THEN
        RAISE EXCEPTION 'Only an administrator can remove members' USING ERRCODE = '42501';
    END IF;
    IF p_user = auth.uid() THEN
        RAISE EXCEPTION 'You cannot remove yourself. Ask another administrator.' USING ERRCODE = 'P0001';
    END IF;
    PERFORM 1 FROM public.eventra_members WHERE organization_id = org FOR UPDATE;
    IF NOT EXISTS (SELECT 1 FROM public.eventra_members WHERE user_id = p_user AND organization_id = org) THEN
        RAISE EXCEPTION 'Member not found' USING ERRCODE = 'P0002';
    END IF;
    UPDATE public.organizations SET payer_user_id = NULL WHERE id = org AND payer_user_id = p_user;
    UPDATE public.member_settings SET supervisor_user_id = NULL WHERE organization_id = org AND supervisor_user_id = p_user;
    DELETE FROM public.member_settings WHERE user_id = p_user;
    DELETE FROM public.eventra_members WHERE user_id = p_user AND organization_id = org;
END $$;

REVOKE ALL ON FUNCTION public.add_org_member(text, text, uuid), public.set_org_member_role(uuid, text), public.remove_org_member(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_org_member(text, text, uuid), public.set_org_member_role(uuid, text), public.remove_org_member(uuid) TO authenticated;

COMMIT;
