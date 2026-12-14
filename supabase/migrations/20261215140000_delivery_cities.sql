-- S10 (docs/archive/design-notes/s10-delivery.md §1, rules §4): the fixed platform list of 73 cities in 13 groups, as in
-- dukanim.az (categories-and-delivery-methods.md §1). Every order of a store with delivery methods names one; a
-- method reaches the whole country or chosen cities from this list. The list is the same for every store and changes
-- only with a migration, so it is a function, not a table: every public table belongs to a store (t1_tenant_schema).
--   delivery_cities()        the list in its display order, readable by everyone (the checkout shows it)
--   is_delivery_city(name)   true for a name on the list; used by the CHECKs on orders and delivery_method_cities
-- A later migration may only add names: a CHECK is not re-run on rows that already exist.
-- Functions only: no data changes.
CREATE FUNCTION public.delivery_cities()
RETURNS TABLE(name text, region text, sort_order integer)
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path TO ''
AS $function$
  SELECT v.name, v.region, v.sort_order FROM (VALUES
  ('Bakı', 'Bakı və Abşeron', 1),
  ('Sumqayıt', 'Bakı və Abşeron', 2),
  ('Abşeron (Xırdalan)', 'Bakı və Abşeron', 3),
  ('Xızı', 'Bakı və Abşeron', 4),
  ('Quba', 'Quba-Xaçmaz', 5),
  ('Qusar', 'Quba-Xaçmaz', 6),
  ('Xaçmaz', 'Quba-Xaçmaz', 7),
  ('Şabran', 'Quba-Xaçmaz', 8),
  ('Siyəzən', 'Quba-Xaçmaz', 9),
  ('Şəki', 'Şəki-Zaqatala', 10),
  ('Zaqatala', 'Şəki-Zaqatala', 11),
  ('Balakən', 'Şəki-Zaqatala', 12),
  ('Qax', 'Şəki-Zaqatala', 13),
  ('Oğuz', 'Şəki-Zaqatala', 14),
  ('Qəbələ', 'Şəki-Zaqatala', 15),
  ('Şamaxı', 'Dağlıq Şirvan', 16),
  ('İsmayıllı', 'Dağlıq Şirvan', 17),
  ('Ağsu', 'Dağlıq Şirvan', 18),
  ('Qobustan', 'Dağlıq Şirvan', 19),
  ('Gəncə', 'Gəncə-Daşkəsən', 20),
  ('Naftalan', 'Gəncə-Daşkəsən', 21),
  ('Daşkəsən', 'Gəncə-Daşkəsən', 22),
  ('Goranboy', 'Gəncə-Daşkəsən', 23),
  ('Göygöl', 'Gəncə-Daşkəsən', 24),
  ('Samux', 'Gəncə-Daşkəsən', 25),
  ('Qazax', 'Qazax-Tovuz', 26),
  ('Ağstafa', 'Qazax-Tovuz', 27),
  ('Tovuz', 'Qazax-Tovuz', 28),
  ('Şəmkir', 'Qazax-Tovuz', 29),
  ('Gədəbəy', 'Qazax-Tovuz', 30),
  ('Mingəçevir', 'Mərkəzi Aran', 31),
  ('Yevlax', 'Mərkəzi Aran', 32),
  ('Ağdaş', 'Mərkəzi Aran', 33),
  ('Bərdə', 'Mərkəzi Aran', 34),
  ('Ucar', 'Mərkəzi Aran', 35),
  ('Zərdab', 'Mərkəzi Aran', 36),
  ('Kürdəmir', 'Mərkəzi Aran', 37),
  ('Ağcabədi', 'Mərkəzi Aran', 38),
  ('Şirvan', 'Şirvan-Salyan', 39),
  ('Salyan', 'Şirvan-Salyan', 40),
  ('Neftçala', 'Şirvan-Salyan', 41),
  ('Hacıqabul', 'Şirvan-Salyan', 42),
  ('Sabirabad', 'Şirvan-Salyan', 43),
  ('Biləsuvar', 'Şirvan-Salyan', 44),
  ('İmişli', 'Mil-Muğan', 45),
  ('Beyləqan', 'Mil-Muğan', 46),
  ('Saatlı', 'Mil-Muğan', 47),
  ('Lənkəran', 'Lənkəran-Astara', 48),
  ('Astara', 'Lənkəran-Astara', 49),
  ('Masallı', 'Lənkəran-Astara', 50),
  ('Cəlilabad', 'Lənkəran-Astara', 51),
  ('Lerik', 'Lənkəran-Astara', 52),
  ('Yardımlı', 'Lənkəran-Astara', 53),
  ('Xankəndi', 'Qarabağ', 54),
  ('Şuşa', 'Qarabağ', 55),
  ('Xocalı', 'Qarabağ', 56),
  ('Xocavənd', 'Qarabağ', 57),
  ('Ağdam', 'Qarabağ', 58),
  ('Tərtər', 'Qarabağ', 59),
  ('Füzuli', 'Qarabağ', 60),
  ('Cəbrayıl', 'Qarabağ', 61),
  ('Laçın', 'Şərqi Zəngəzur', 62),
  ('Kəlbəcər', 'Şərqi Zəngəzur', 63),
  ('Qubadlı', 'Şərqi Zəngəzur', 64),
  ('Zəngilan', 'Şərqi Zəngəzur', 65),
  ('Naxçıvan', 'Naxçıvan', 66),
  ('Şərur', 'Naxçıvan', 67),
  ('Babək', 'Naxçıvan', 68),
  ('Ordubad', 'Naxçıvan', 69),
  ('Culfa', 'Naxçıvan', 70),
  ('Kəngərli', 'Naxçıvan', 71),
  ('Sədərək', 'Naxçıvan', 72),
  ('Şahbuz', 'Naxçıvan', 73)
  ) AS v(name, region, sort_order)
  ORDER BY v.sort_order
$function$;

REVOKE ALL ON FUNCTION public.delivery_cities() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delivery_cities() TO anon, authenticated, service_role, store_api;

CREATE FUNCTION public.is_delivery_city(p_name text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path TO ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.delivery_cities() AS c WHERE c.name = p_name)
$function$;

REVOKE ALL ON FUNCTION public.is_delivery_city(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_delivery_city(text) TO anon, authenticated, service_role, store_api;
