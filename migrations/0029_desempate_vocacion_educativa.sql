-- Vocación Educativa: empate a votos entre IES Tolosa y Nemesio Andrades Rodríguez (Neme).
-- Según las bases (apartado 7), el desempate corresponde a la redacción de InfoLinense, que elige a IES Tolosa.
-- Los votos no se modifican.
UPDATE categories
   SET winner_nominee_id = (SELECT id FROM nominees WHERE slug = 'ies-tolosa'),
       winner_reason = 'Empate a votos con Nemesio Andrades Rodríguez (Neme). Según las bases, el desempate lo decide la redacción de InfoLinense.',
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
 WHERE slug = 'vocacion-educativa' AND winner_nominee_id IS NULL;

INSERT INTO audit_log (actor, action, entity, entity_id, reason, after_json, created_at)
SELECT 'organizacion', 'category.winner.tiebreak', 'category', id,
       'Desempate de la redacción según las bases (apartado 7).',
       json_object('winner_nominee_id', winner_nominee_id), strftime('%Y-%m-%dT%H:%M:%fZ','now')
  FROM categories WHERE slug = 'vocacion-educativa';
