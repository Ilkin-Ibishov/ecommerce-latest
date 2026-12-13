-- S12: the owner approves or hides a review and never edits it (docs/rules/10-customers-and-their-data.md).
-- Only approved, moderated_at and moderated_by may change after insert (ST204), whoever writes. A new review always
-- starts waiting: approved false, no moderation time (ST205). Any change of approved stamps the moderation time and,
-- for a signed-in writer, who moderated.
CREATE FUNCTION public.trg_comments_never_edited()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF tg_op = 'INSERT' THEN
    IF new.approved OR new.moderated_at IS NOT NULL OR new.moderated_by IS NOT NULL THEN
      RAISE EXCEPTION 'A new review waits for approval' USING ERRCODE = 'ST205';
    END IF;
    RETURN new;
  END IF;
  IF new.content IS DISTINCT FROM old.content
     OR new.rating IS DISTINCT FROM old.rating
     OR new.user_id IS DISTINCT FROM old.user_id
     OR new.product_id IS DISTINCT FROM old.product_id
     OR new.store_id IS DISTINCT FROM old.store_id
     OR new.created_at IS DISTINCT FROM old.created_at THEN
    RAISE EXCEPTION 'A review is never edited' USING ERRCODE = 'ST204';
  END IF;
  -- A change of approved is a moderation: record when and by whom even when the writer did not.
  IF new.approved IS DISTINCT FROM old.approved AND new.moderated_at IS NOT DISTINCT FROM old.moderated_at THEN
    new.moderated_at := now();
    new.moderated_by := COALESCE(auth.uid(), new.moderated_by);
  END IF;
  RETURN new;
END;
$function$;

REVOKE ALL ON FUNCTION public.trg_comments_never_edited() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_comments_never_edited BEFORE INSERT OR UPDATE ON public.comments
  FOR EACH ROW EXECUTE FUNCTION public.trg_comments_never_edited();
