-- Pause the full activity log (added in 20261215000100) to keep writes light for now.
-- The original logging of people, roles, departments, invitations and money stays on.
-- To bring the full log back later, re-create these triggers (see 20261215000100).
drop trigger if exists audit_tasks on public.tasks;
drop trigger if exists audit_task_notes on public.task_notes;
drop trigger if exists audit_projects on public.projects;
drop trigger if exists audit_project_members on public.project_members;
drop trigger if exists audit_kpis on public.kpis;
drop trigger if exists audit_kpi_values on public.kpi_values;
drop trigger if exists audit_target_metrics on public.target_metrics;
drop trigger if exists audit_weekly_targets on public.weekly_targets;
drop trigger if exists audit_activity_logs on public.activity_logs;
drop trigger if exists audit_meetings on public.meetings;
drop trigger if exists audit_meeting_invitees on public.meeting_invitees;
drop trigger if exists audit_google_connections on public.google_connections;
drop trigger if exists audit_performance_reviews on public.performance_reviews;
drop trigger if exists audit_profile_private on public.profile_private;
drop trigger if exists audit_app_settings on public.app_settings;
drop trigger if exists audit_brand_lists on public.brand_lists;
drop trigger if exists audit_brand_list_members on public.brand_list_members;
drop trigger if exists audit_brands on public.brands;
drop trigger if exists audit_onboarded_brands on public.onboarded_brands;
drop trigger if exists audit_partner_credentials on public.partner_credentials;
drop trigger if exists audit_partner_credential_secrets on public.partner_credential_secrets;
drop trigger if exists audit_credential_access_log on public.credential_access_log;
