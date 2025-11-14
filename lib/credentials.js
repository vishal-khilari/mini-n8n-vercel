// lib/credentials.js
// Simple credential resolver. In prod replace with DB+encryption lookup.
// Policy: prefer credentials passed in request payload; fallback to env variables.

async function getCredential(credRef = {}, requestCredentials = {}) {
  // credRef may be { provider: "openai", id: "cred-id" } or { secret: "sk-..." } for dev
  if (!credRef) return null;
  if (credRef.secret) return credRef.secret; // dev-only, plain secret

  // If request included credentials object (per-request)
  if (requestCredentials && credRef.provider && requestCredentials[credRef.provider]) {
    return requestCredentials[credRef.provider];
  }

  // Fallback to env variables (global keys)
  if (credRef.provider === 'openai') return process.env.OPENAI_API_KEY || null;
  if (credRef.provider === 'google' || credRef.provider === 'gemini') return process.env.GOOGLE_API_KEY || null;

  // If credRef.id is provided: in prod, lookup in DB or Vercel KV, decrypt using MASTER key
  // Example placeholder: return await dbLookupAndDecrypt(credRef.id)
  return null;
}

module.exports = { getCredential };
