-- F13a: makes the CRM database and the account the CRM server logs in with. Run once, connected as postgres.
-- Before running, replace CHANGE_ME with a password of your own and put the same value in backend/.env
-- (CRM_DB_PASSWORD). Do not save the real password in this file or send it to anyone.
CREATE ROLE crm_app LOGIN PASSWORD 'CHANGE_ME';
CREATE DATABASE dio_crm OWNER crm_app ENCODING 'UTF8';
