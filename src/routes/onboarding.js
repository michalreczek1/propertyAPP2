'use strict';

const router = require('express').Router();
const { z } = require('zod');
const db = require('../db');
const { validate } = require('../middleware/validate');
const { canAccessProperty, canAccessUnit, canAccessTenant, canAccessContract } = require('../utils/scope');

const KEY = 'onboarding.v1';
const reference = z.number().int().positive().nullable();
const StateSchema = z
  .object({
    status: z.enum(['active', 'paused', 'completed']),
    step: z.number().int().min(1).max(6),
    property_id: reference.default(null),
    unit_id: reference.default(null),
    tenant_id: reference.default(null),
    contract_id: reference.default(null),
  })
  .strict();

router.use((req, res, next) => {
  if (!req.user?.id || req.user.role === 'admin')
    return res.status(403).json({ error: 'user_account_required' });
  next();
});

router.get('/', (req, res) => {
  const uid = req.user.id;
  const saved = db
    .prepare('SELECT value FROM user_settings WHERE owner_user_id = ? AND key = ?')
    .get(uid, KEY);
  let state = null;
  try {
    state = StateSchema.parse(JSON.parse(saved?.value || 'null'));
  } catch {
    /* No saved setup yet. */
  }
  const counts = {};
  for (const table of ['properties', 'tenants', 'payments', 'expenses', 'tasks']) {
    counts[table] = db
      .prepare(`SELECT COUNT(*) AS count FROM ${table} WHERE owner_user_id = ?`)
      .get(uid).count;
  }
  counts.units = db
    .prepare(
      'SELECT COUNT(*) AS count FROM units u JOIN properties p ON p.id = u.property_id WHERE p.owner_user_id = ?',
    )
    .get(uid).count;
  counts.contracts = db
    .prepare(
      'SELECT COUNT(*) AS count FROM contracts c JOIN units u ON u.id = c.unit_id JOIN properties p ON p.id = u.property_id WHERE p.owner_user_id = ?',
    )
    .get(uid).count;
  res.json({
    auto_open: state ? state.status === 'active' : Object.values(counts).every((count) => count === 0),
    state: state || {
      status: 'active',
      step: 1,
      property_id: null,
      unit_id: null,
      tenant_id: null,
      contract_id: null,
    },
    counts,
  });
});

router.put('/', validate(StateSchema), (req, res) => {
  const state = req.body;
  for (const [field, check] of Object.entries({
    property_id: canAccessProperty,
    unit_id: canAccessUnit,
    tenant_id: canAccessTenant,
    contract_id: canAccessContract,
  })) {
    if (state[field] && !check(db, req, state[field]))
      return res.status(404).json({ error: 'related_not_found' });
  }
  db.prepare(
    `INSERT INTO user_settings(owner_user_id, key, value, updated_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(owner_user_id, key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`,
  ).run(req.user.id, KEY, JSON.stringify(state));
  res.json({ state });
});

module.exports = router;
