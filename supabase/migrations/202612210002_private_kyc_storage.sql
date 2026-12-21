-- Keep identity documents private and scoped to the authenticated seller.
insert into storage.buckets (id, name, public)
values ('kyc-documents', 'kyc-documents', false)
on conflict (id) do update set public = false;

drop policy if exists "KYC users upload own documents" on storage.objects;
create policy "KYC users upload own documents"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'kyc-documents'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "KYC users read own documents" on storage.objects;
create policy "KYC users read own documents"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'kyc-documents'
  and (storage.foldername(name))[1] = auth.uid()::text
);