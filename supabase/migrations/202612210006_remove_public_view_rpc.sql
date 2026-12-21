-- Remove the public SECURITY DEFINER view counter RPC.
revoke execute on function public.increment_views(bigint) from public, anon, authenticated;
drop function if exists public.increment_views(bigint);