-- S4 audit fix, finding 6 (docs/archive/audits/claude-s4-stock-flows-audit-counts-cost-proof.md; rules §3 "lines in the same
-- zone or with none need the owner's resolution"): zones were compared as typed, so "Rəf 1" and "rəf  1" were two
-- zones and the same shelf counted twice added up with no resolution. stocktake_zone_key gives the form two zones are
-- compared in: runs of spaces (space, tab, line breaks, no-break space) become one space, the ends are trimmed, and
-- the text is lower case the Azerbaijani way (I -> ı, İ -> i, then lower()). Blank is no zone (NULL).
-- post_stocktake (20261214150500) groups zones by it; the review page (artifacts/api-server/src/lib/stocktake-zone.ts)
-- does the same in TypeScript. Granted like the other stock functions. No data changes.

CREATE FUNCTION public.stocktake_zone_key(p_zone text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path TO ''
AS $function$
  SELECT NULLIF(lower(translate(btrim(regexp_replace(p_zone, '[ \t\n\r\f\v ]+', ' ', 'g'), ' '), 'Iİ', 'ıi')), '')
$function$;

REVOKE ALL ON FUNCTION public.stocktake_zone_key(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.stocktake_zone_key(text) TO store_api, service_role;
