-- 20261204042536_members_employee.sql — members_employee
-- Applied in filename order by db/migrate.ts (DEC-013).


-- Issue 315: an admin's mark that a member is a Re:Source Cleveland employee. Off for every existing member and for a
-- member created afterwards. `members` already carries the audit trigger (DEC-019).
alter table members add column employee boolean not null default false;
