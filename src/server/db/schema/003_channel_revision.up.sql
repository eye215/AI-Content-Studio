ALTER TABLE studio.channels ADD COLUMN revision integer NOT NULL DEFAULT 1 CHECK (revision > 0);
