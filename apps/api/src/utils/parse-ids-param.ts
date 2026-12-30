/**
 * Parses a comma-separated (or repeated) ID query param into unique IDs.
 * Blank input returns `undefined`, meaning "no filter".
 */
export function parseIdsParam(
  raw: string | string[] | undefined,
): string[] | undefined {
  if (!raw) return undefined;
  const ids = [raw]
    .flat()
    .flatMap((value) => value.split(','))
    .map((id) => id.trim())
    .filter((id) => id.length > 0);
  return ids.length > 0 ? Array.from(new Set(ids)) : undefined;
}
