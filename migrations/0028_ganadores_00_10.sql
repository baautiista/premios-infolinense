-- Publicación automática de ganadores: domingo 6 de diciembre de 2026 a las 00:10 (hora de Madrid).
INSERT INTO settings (key, value, updated_by) VALUES ('results_at', '2026-12-05T23:10:00.000Z', 'organizacion')
  ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_by = excluded.updated_by;
INSERT INTO settings (key, value, updated_by) VALUES ('auto_winners', '1', 'organizacion')
  ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_by = excluded.updated_by;
