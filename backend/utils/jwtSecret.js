// JWT secret (security fix, 2026-12-17): there is NO fallback secret.
// A missing or too-short JWT_SECRET must stop the server from starting,
// otherwise anyone who knows the old hard-coded fallback could forge
// tokens for any seller account. Set a long random JWT_SECRET in the
// hosting environment (Render) before deploying.
const MIN_LENGTH = 16;

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || String(secret).length < MIN_LENGTH) {
    throw new Error(
      'JWT_SECRET environment variable is missing or too short ' +
      `(minimum ${MIN_LENGTH} characters). Set a long random JWT_SECRET ` +
      'in the server environment and restart.'
    );
  }
  return secret;
}

module.exports = { getJwtSecret, MIN_LENGTH };
