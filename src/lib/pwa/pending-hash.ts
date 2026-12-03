let pendingQuickHash = "";

export function setPendingQuickHash(hash: string): void {
  if (hash && (hash.includes("quick=") || hash.includes("batch="))) {
    pendingQuickHash = hash.startsWith("#") ? hash : `#${hash}`;
  }
}

export function peekPendingQuickHash(): string {
  return pendingQuickHash;
}

export function consumePendingQuickHash(): string {
  const value = pendingQuickHash;
  pendingQuickHash = "";
  return value;
}
