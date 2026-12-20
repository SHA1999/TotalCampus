-- The automation member runs workflows inside TotalCampus. It is an administrator, so nobody may
-- ever sign in as it: no Keycloak account can be linked to it.
DELETE FROM campus.identities WHERE login='automation';
ALTER TABLE campus.identities ADD CONSTRAINT identities_not_automation CHECK (login <> 'automation');
