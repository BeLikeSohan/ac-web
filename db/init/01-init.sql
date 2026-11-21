-- Runs once, on first initialisation of the data volume.
-- The primary database (POSTGRES_DB) already exists; create the test database.
CREATE DATABASE astro_test;

CREATE EXTENSION IF NOT EXISTS vector;

\connect astro_test
CREATE EXTENSION IF NOT EXISTS vector;
