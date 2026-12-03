-- Jalankan script ini sekali di Supabase SQL Editor (https://supabase.com/dashboard -> SQL Editor)
-- Script ini membuat 2 tabel khusus agar data Dana Darurat & Tabungan Emas
-- AMAN dan TIDAK ikut terhapus saat menjalankan "Hapus Semua Data Full" bulanan.

-- 1. TABEL KHUSUS DANA DARURAT
create table if not exists public.emergency_fund_entries (
  id bigint primary key,
  owner_id text not null default 'rocky-hijab',
  date text not null,
  kind text not null default 'in', -- 'in' = nabung/tambah saldo, 'out' = dipakai belanja/beli emas
  amount bigint not null default 0,
  month_key text not null default '',
  cutoff_date text not null default '',
  is_auto_target boolean not null default false,
  target_type text not null default 'expense', -- 'target_5pct' | 'topup' | 'expense' | 'gold'
  description text not null default '',
  linked_tx_id bigint null,
  linked_gold_id bigint null,
  created_at timestamptz not null default now()
);

create index if not exists idx_emergency_fund_entries_owner_date
  on public.emergency_fund_entries (owner_id, date desc);

alter table public.emergency_fund_entries enable row level security;

drop policy if exists "emergency_fund_entries_all_access" on public.emergency_fund_entries;
create policy "emergency_fund_entries_all_access"
  on public.emergency_fund_entries
  for all
  to anon, authenticated
  using (true)
  with check (true);

grant select, insert, update, delete on table public.emergency_fund_entries to anon, authenticated;


-- 2. TABEL KHUSUS TABUNGAN EMAS (BELI & JUAL)
create table if not exists public.gold_purchases (
  id bigint primary key,
  owner_id text not null default 'rocky-hijab',
  date text not null,
  entry_type text not null default 'buy', -- 'buy' | 'sell'
  funding_source text not null default 'main', -- 'main' (Kas Utama) | 'emergency_fund' (Dana Darurat)
  gram numeric(12,4) not null default 0,
  price_per_gram bigint not null default 0,
  gold_amount bigint not null default 0,
  admin_fee bigint not null default 0,
  total_payment bigint not null default 0,
  description text not null default '',
  linked_tx_id bigint null,
  linked_emergency_id bigint null,
  created_at timestamptz not null default now()
);

create index if not exists idx_gold_purchases_owner_date
  on public.gold_purchases (owner_id, date desc);

alter table public.gold_purchases enable row level security;

drop policy if exists "gold_purchases_all_access" on public.gold_purchases;
create policy "gold_purchases_all_access"
  on public.gold_purchases
  for all
  to anon, authenticated
  using (true)
  with check (true);

grant select, insert, update, delete on table public.gold_purchases to anon, authenticated;
