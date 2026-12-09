import { Prisma } from "@prisma/client";

type Snapshot = { source: object };

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value).filter(([, part]) => part !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([key, part]) => `${JSON.stringify(key)}:${canonical(part)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** Compara JSON sin depender del orden de claves que devuelve jsonb. */
export function sameJson(left: unknown, right: unknown) {
  return canonical(left) === canonical(right);
}

/** La referencia persistida debe coincidir con la copia revisada y la fuente vigente. */
export function publicationSourceMatches(reference: Prisma.JsonValue | null, stored: Prisma.JsonValue, current: Snapshot) {
  const snapshot = stored as { source?: unknown };
  if (!snapshot.source) return false;
  const expected = canonical(current.source);
  const normalize = (value: unknown) => {
    const item = value as { policy?: { liveEvents?: boolean } };
    return item?.policy ? { ...item, policy: { ...item.policy, liveEvents: item.policy.liveEvents === true } } : item;
  };
  return canonical(snapshot.source) === expected && canonical(normalize(stored)) === canonical(normalize(current))
    && (reference === null || canonical(reference) === expected);
}
