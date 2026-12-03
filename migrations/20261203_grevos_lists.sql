-- A GrevOS screen's shared lists (JSON), as it last sent them, for the account's phones.
ALTER TABLE grevos_devices ADD COLUMN lists TEXT;
