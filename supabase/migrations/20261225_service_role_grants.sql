-- Ran in the SQL editor on 25 Dec 2026 (approved by Rania).
-- Edge Functions read tables with the server-only service_role; it had lost its table grants (403 "read failed").
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
