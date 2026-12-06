/** Shared local map namespace; no client or cloud initialization. */
export function getUserScopedKey(baseKey: string, userId?: string | null): string {
  return `${baseKey}:${userId?.trim() || "guest"}`;
}
