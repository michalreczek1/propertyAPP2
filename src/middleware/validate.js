'use strict';
/** Adapter zod → express middleware. */
function validate(schema, where = 'body') {
  return (req, _res, next) => {
    const data = req[where];
    const parsed = schema.safeParse(data);
    if (!parsed.success) return next(parsed.error);
    req[where] = parsed.data;
    next();
  };
}
// Zod 4 applies defaults even inside partial schemas. Updates may only
// write keys supplied by the caller, while retaining validation and coercion.
function validateUpdate(schema) {
  const partial = schema.partial();
  return (req, _res, next) => {
    const parsed = partial.safeParse(req.body);
    if (!parsed.success) return next(parsed.error);
    req.body = Object.fromEntries(
      Object.entries(parsed.data).filter(([key]) => Object.hasOwn(req.body, key)),
    );
    next();
  };
}
module.exports = { validate, validateUpdate };
