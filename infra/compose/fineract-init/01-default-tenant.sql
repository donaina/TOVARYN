-- Fineract keeps its tenant registry in fineract_tenants (POSTGRES_DB) and the
-- data of tenant "default" in a separate database it expects to exist
-- (FINERACT_DEFAULT_TENANTDB_NAME). It does not create it: without this,
-- startup fails with `database "fineract_default" does not exist` (issue #133).
-- Runs once, when the db-fineract volume is first initialised.
CREATE DATABASE fineract_default OWNER fineract;
