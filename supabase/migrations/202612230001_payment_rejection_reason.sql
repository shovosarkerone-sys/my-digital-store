alter table public.orders
  add column if not exists payment_rejection_reason text;
