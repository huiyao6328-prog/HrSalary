alter function public.guard_versioned_config() set search_path = public;

-- trigger functions never need to be callable through the API
revoke execute on function public.audit_trigger() from public, anon, authenticated;
