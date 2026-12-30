ALTER TABLE public.attendance
  ADD COLUMN IF NOT EXISTS check_in_selfie_path text,
  ADD COLUMN IF NOT EXISTS check_out_selfie_path text;

COMMENT ON COLUMN public.attendance.check_in_selfie_path IS 'Private Storage path for employee mobile check-in selfie';
COMMENT ON COLUMN public.attendance.check_out_selfie_path IS 'Private Storage path for employee mobile check-out selfie';
