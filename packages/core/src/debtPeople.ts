export function debtPeopleSql(): string[] {
  const same = `p.deleted=0 AND lower(trim(p.name))=lower(trim(debts.person))`;
  return [
    `INSERT OR IGNORE INTO people(id, updated_at, deleted, name, contact_id, color, sort, archived)
     SELECT 'debt:' || lower(trim(person)), 1, 0, trim(person), NULL, NULL, 1000, 0 FROM debts
     WHERE deleted=0 AND person_id IS NULL AND trim(person)<>''
       AND NOT EXISTS (SELECT 1 FROM people p WHERE ${same})
     GROUP BY lower(trim(person))`,
    `UPDATE debts SET person_id=(SELECT p.id FROM people p WHERE ${same} ORDER BY p.sort, p.id LIMIT 1)
     WHERE person_id IS NULL AND trim(person)<>'' AND EXISTS (SELECT 1 FROM people p WHERE ${same})`,
  ];
}
