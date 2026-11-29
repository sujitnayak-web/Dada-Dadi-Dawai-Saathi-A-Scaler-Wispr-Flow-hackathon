// Small helpers for checking user input and raising clean JSON errors.

// Throw this anywhere; the central error handler in app.js turns it into
// { ok:false, error:{ code, message } } with the right HTTP status.
class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// Must be a non-empty string (trimmed). Returns the trimmed string.
function requireString(value, name, { max = 2000 } = {}) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ApiError(400, 'invalid_input', `"${name}" is required and must be a non-empty string`);
  }
  if (value.length > max) {
    throw new ApiError(400, 'invalid_input', `"${name}" is too long (max ${max} characters)`);
  }
  return value.trim();
}

// Must be a positive whole number (accepts "5" or 5). Returns a number.
function requireInt(value, name) {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) {
    throw new ApiError(400, 'invalid_input', `"${name}" must be a positive integer`);
  }
  return n;
}

// Must be one of the allowed values.
function requireOneOf(value, name, allowed) {
  if (!allowed.includes(value)) {
    throw new ApiError(400, 'invalid_input', `"${name}" must be one of: ${allowed.join(', ')}`);
  }
  return value;
}

module.exports = { ApiError, requireString, requireInt, requireOneOf };