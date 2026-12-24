-- Undo 20261224170100_place_recipient_order.sql: the gift order function goes; orders already placed keep their rows.
DROP FUNCTION IF EXISTS public.place_recipient_order(uuid, uuid, text, text, text, numeric, numeric, numeric, jsonb, jsonb,
  text, uuid, text, numeric, uuid, jsonb, jsonb);
