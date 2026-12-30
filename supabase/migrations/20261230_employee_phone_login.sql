-- Employee phone + PIN authentication support.
-- Run once in Supabase SQL Editor. This does not change existing attendance rows.
ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS pin_hash text;

CREATE UNIQUE INDEX IF NOT EXISTS employees_phone_normalized_uidx
ON public.employees (
  regexp_replace(coalesce(phone, ''), '\D', '', 'g')
)
WHERE phone IS NOT NULL AND btrim(phone) <> '';

CREATE TABLE IF NOT EXISTS public.employee_login_attempts (
  phone_hash text PRIMARY KEY,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0
);

ALTER TABLE public.employee_login_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.employee_login_attempts FROM anon, authenticated;
GRANT ALL ON public.employee_login_attempts TO service_role;

CREATE OR REPLACE FUNCTION public.consume_employee_login_attempt(p_phone_hash text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_attempts integer;
BEGIN
  INSERT INTO public.employee_login_attempts(phone_hash, window_started_at, attempts)
  VALUES (p_phone_hash, now(), 1)
  ON CONFLICT (phone_hash) DO UPDATE
  SET
    attempts = CASE
      WHEN public.employee_login_attempts.window_started_at < now() - interval '15 minutes' THEN 1
      ELSE public.employee_login_attempts.attempts + 1
    END,
    window_started_at = CASE
      WHEN public.employee_login_attempts.window_started_at < now() - interval '15 minutes' THEN now()
      ELSE public.employee_login_attempts.window_started_at
    END
  RETURNING attempts INTO v_attempts;

  RETURN v_attempts <= 5;
END;
$$;

CREATE OR REPLACE FUNCTION public.clear_employee_login_attempts(p_phone_hash text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM public.employee_login_attempts WHERE phone_hash = p_phone_hash;
$$;

REVOKE ALL ON FUNCTION public.consume_employee_login_attempt(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.clear_employee_login_attempts(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_employee_login_attempt(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.clear_employee_login_attempts(text) TO service_role;

-- Explicitly allow the employee portal to read only the signed-in employee's records.
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS employee_portal_attendance_read ON public.attendance;
CREATE POLICY employee_portal_attendance_read
ON public.attendance FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.role = 'employee'
      AND p.employee_id = attendance.employee_id
  )
);

DROP POLICY IF EXISTS employee_portal_leave_read ON public.leave_requests;
CREATE POLICY employee_portal_leave_read
ON public.leave_requests FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.role = 'employee'
      AND p.employee_id = leave_requests.employee_id
  )
);

DROP POLICY IF EXISTS employee_portal_leave_insert ON public.leave_requests;
CREATE POLICY employee_portal_leave_insert
ON public.leave_requests FOR INSERT TO authenticated
WITH CHECK (
  status = 'pending'
  AND EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.role = 'employee'
      AND p.employee_id = leave_requests.employee_id
  )
);

DROP POLICY IF EXISTS employee_portal_profile_read ON public.profiles;
CREATE POLICY employee_portal_profile_read
ON public.profiles FOR SELECT TO authenticated
USING (id = auth.uid());
