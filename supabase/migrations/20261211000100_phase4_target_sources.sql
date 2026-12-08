-- Phase 4 (part 1): Business Relations weekly-target sources. New enum values must be
-- committed before use, so the rest of Phase 4 is in the next migration.
alter type public.target_source add value if not exists 'br_contacted';
alter type public.target_source add value if not exists 'br_followups';
alter type public.target_source add value if not exists 'br_onboarded';
alter type public.target_source add value if not exists 'br_catalogues';
