/** Thrown when a client-supplied entry UUID belongs to another user. */
export class EntryIdConflictError extends Error {
  constructor() {
    super("ENTRY_ID_CONFLICT");
    this.name = "EntryIdConflictError";
  }
}

export function isUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = (err as { code?: string | number }).code;
  const errorNum = (err as { errorNum?: number }).errorNum;
  // 23505 = Postgres unique violation, 1210 = ArangoDB unique constraint violation
  if (code === "23505" || code === 409 || errorNum === 1210) return true;
  const msg = err instanceof Error ? err.message.toLowerCase() : "";
  return msg.includes("unique") || msg.includes("duplicate") || msg.includes("conflict");
}