function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function adminConfigured(): boolean {
  return Boolean(process.env.ADMIN_PASSWORD?.trim());
}

export function isAdmin(request: Request): boolean {
  const expected = process.env.ADMIN_PASSWORD?.trim();
  // No password configured → open (local/dev convenience). Set ADMIN_PASSWORD
  // in production to require the header.
  if (!expected) return true;
  const provided = request.headers.get("x-admin-password") ?? "";
  return constantTimeEqual(provided, expected);
}
