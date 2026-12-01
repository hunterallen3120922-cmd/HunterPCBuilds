-- 12: lets you archive a printer you've retired (Edit printer → Archive). It leaves the printer list
-- and the "Printer" choices for new prints, but its past prints and payoff history stay. Restore brings it back.
-- Run once in Supabase: SQL Editor > New query > paste > Run. Safe to run again.
alter table public.printers add column if not exists archived_at timestamptz;
