-- One-off: give every shared store that has no control-plane registry row one (#380).
--
-- Sign-up provisioning writes this row (artifacts/api-server/src/lib/platform/provision-steps.ts, step
-- "register"). Stores made before the control plane moved into schema control_plane (PR #372), or by an
-- API still running older code, never got one, so the platform store list does not show them.
--
-- Run by hand in the SQL editor of the project it is meant for, after setting the two values below to
-- that environment's PLATFORM_DOMAIN and PUBLIC_API_URL. Safe to run twice: it only adds missing rows.
-- It does not activate a store; a store still in 'provisioning' keeps that status.
with params(platform_domain, api_url) as (
  values ('<PLATFORM_DOMAIN>', '<PUBLIC_API_URL>')
)
insert into control_plane.stores (
  name, name_normalized, owner_name, owner_email, instance_url, metrics_endpoint_url,
  per_store_credential_hash, shared_store_id, platform_status, subscription_status
)
select
  s.slug,
  lower(s.slug),
  g.owner_name,
  s.slug || '@stores.' || lower(p.platform_domain),
  'https://' || d.hostname,
  rtrim(p.api_url, '/') || '/api/store-metrics',
  'shared',
  s.id,
  case when s.status = 'active' then 'active' else 'onboarding' end,
  'trialing'
from public.stores s
cross join params p
join public.store_domains d on d.store_id = s.id and d.is_primary
left join public.store_signups g on g.store_id = s.id
where not exists (select 1 from control_plane.stores c where c.shared_store_id = s.id)
returning name, platform_status;
