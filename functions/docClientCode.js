const CLIENT_ID = /^[A-Za-z0-9]{1,128}$/;

function resolveDocClientCode({ isAdmin, uid, authCode, requestedClientId }) {
  if (isAdmin && String(requestedClientId || "").trim()) {
    const id = String(requestedClientId).trim();
    if (!CLIENT_ID.test(id)) return { error: "invalid" };
    return { code: id, asAdmin: true };
  }
  const fromAuth = String(authCode || "").trim();
  return { code: fromAuth || String(uid || "").trim(), asAdmin: false };
}

module.exports = { resolveDocClientCode };
