-- 13: lets customers leave a review from the site's "Leave a review" button. New ones wait in the admin
-- portal's Reviews tab under "Waiting for your OK" and never show on the site until you approve them.
-- Run once in Supabase: SQL Editor > New query > paste > Run. Safe to run again. Run after 9-reviews.sql.

alter table public.reviews add column if not exists pending boolean not null default false;      -- true = waiting for your OK
alter table public.reviews add column if not exists stars smallint check (stars between 1 and 5);  -- star rating they picked on the site
alter table public.reviews drop constraint if exists reviews_source_check;
alter table public.reviews add constraint reviews_source_check check (source in ('ebay', 'in person', 'facebook', 'site', 'other'));

-- The site can add a review that's waiting for your OK, and nothing else. It can't publish it, read it back, or change it.
drop policy if exists "the site can send reviews" on public.reviews;
create policy "the site can send reviews" on public.reviews
  for insert to anon, authenticated
  with check (source = 'site' and pending and not published and item_number is null and price is null
              and reviewed_on = current_date and char_length(comment) <= 1000);
grant insert on public.reviews to anon;
