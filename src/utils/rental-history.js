'use strict';
function unitHasHistory(db, id) {
  return !!db
    .prepare(
      `SELECT 1 FROM payments WHERE unit_id = ? UNION ALL SELECT 1 FROM contracts WHERE unit_id = ?
    UNION ALL SELECT 1 FROM expenses WHERE unit_id = ? UNION ALL SELECT 1 FROM tenants WHERE current_unit_id = ?
    UNION ALL SELECT 1 FROM documents WHERE related_entity_type = 'unit' AND related_entity_id = ? LIMIT 1`,
    )
    .get(id, id, id, id, id);
}
function propertyHasHistory(db, id) {
  return (
    db
      .prepare('SELECT id FROM units WHERE property_id = ?')
      .all(id)
      .some((u) => unitHasHistory(db, u.id)) ||
    !!db
      .prepare(
        `SELECT 1 FROM expenses WHERE property_id = ? UNION ALL SELECT 1 FROM documents WHERE related_entity_type = 'property' AND related_entity_id = ?
      UNION ALL SELECT 1 FROM recurring_costs WHERE property_id = ? LIMIT 1`,
      )
      .get(id, id, id)
  );
}
module.exports = { unitHasHistory, propertyHasHistory };
