-- Invitations: store emails in lower case and make `email` itself unique, so upserts
-- (insert or update by email) work. Replaces the expression index on lower(email).
update public.invitations set email = lower(trim(email)) where email <> lower(trim(email));

drop index if exists public.invitations_email_key;
alter table public.invitations add constraint invitations_email_key unique (email);
alter table public.invitations add constraint invitations_email_lowercase check (email = lower(email));
