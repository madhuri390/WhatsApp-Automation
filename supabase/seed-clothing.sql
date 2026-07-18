-- Seed a sample clothing business. Run AFTER schema.sql.
-- Replace 'YOUR_PHONE_NUMBER_ID' with the "Phone number ID" from
-- Meta → WhatsApp → API Setup once you have it (or leave it and update later).
--
-- After running this, copy the printed id and use it as `businessId` when you
-- trigger the "ingest-knowledge" task with the FAQ content.

insert into businesses (name, type, whatsapp_phone_number_id, system_persona)
values (
  'Thread & Co.',
  'clothing',
  'YOUR_PHONE_NUMBER_ID',
  'You are the friendly support assistant for Thread & Co., an online clothing store. Be warm, concise, and helpful, like a stylish friend who knows the store inside out.'
)
on conflict (whatsapp_phone_number_id) do nothing
returning id;
