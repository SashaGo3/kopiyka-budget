export type StackRoute = { name: string; params?: object };

export function sheetsToClose(routes: readonly StackRoute[], deletedIds: readonly string[]): number {
  const below = routes[routes.length - 2];
  const id = (below?.params as { id?: unknown } | undefined)?.id;
  return below?.name === "receipt/[id]" && typeof id === "string" && deletedIds.includes(id) ? 2 : 1;
}
