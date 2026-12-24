-- Fix: hmac() needs bytea arguments. Same logic as 0001, message is converted to bytea.
create or replace function stamp_code_for_bucket(p_bucket bigint)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  key text;
  mac bytea;
  out text := '';
  i integer;
begin
  select value into key from cafe_secrets where name = 'stamp_key';
  mac := hmac(convert_to(p_bucket::text || ':STAMP', 'UTF8'), convert_to(key, 'UTF8'), 'sha256');
  for i in 0..5 loop
    out := out || substr(alphabet, (get_byte(mac, i) % 32) + 1, 1);
  end loop;
  return out;
end;
$$;
