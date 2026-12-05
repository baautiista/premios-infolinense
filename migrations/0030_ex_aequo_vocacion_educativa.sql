-- Vocación Educativa: la redacción concede el premio ex aequo (empate a votos), según el apartado 7 de las bases.
ALTER TABLE categories ADD COLUMN co_winner_nominee_id INTEGER REFERENCES nominees(id);

UPDATE categories
   SET winner_nominee_id = (SELECT id FROM nominees WHERE slug = 'ies-tolosa'),
       co_winner_nominee_id = (SELECT id FROM nominees WHERE slug = 'nemesio-andrades-neme'),
       winner_reason = 'Empate a votos. La redacción de InfoLinense, según las bases, concede el premio ex aequo a IES Tolosa y a Nemesio Andrades Rodríguez (Neme).',
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
 WHERE slug = 'vocacion-educativa';

INSERT INTO audit_log (actor, action, entity, entity_id, reason, after_json)
SELECT 'organizacion', 'category.winner.ex_aequo', 'category', id, 'Desempate de la redacción: premio compartido (bases, apartado 7).',
       json_object('winner_nominee_id', winner_nominee_id, 'co_winner_nominee_id', co_winner_nominee_id)
  FROM categories WHERE slug = 'vocacion-educativa';
