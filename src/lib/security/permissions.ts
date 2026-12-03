export type VisibilityScope = "personal" | "shared";
export type AccessAction = "read" | "write";

export interface OwnedResource {
  ownerId: string;
  visibility?: string;
}

export function canAccessResource(
  sessionUid: string,
  resource: OwnedResource,
  _action: AccessAction
): boolean {
  return resource.ownerId === sessionUid;
}
