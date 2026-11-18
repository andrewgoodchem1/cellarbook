// Three-way merge: only combine independent edits. Never guess on same-field conflicts.
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const record = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const keyed = (v: unknown[]): v is Array<Record<string, unknown> & { id: string }> => v.every((item) => record(item) && typeof item.id === "string") && new Set(v.map((item) => (item as { id: string }).id)).size === v.length;

export function mergeCellarChanges<T>(base: T, local: T, remote: T): { value: T; conflicts: string[] } {
  const conflicts: string[] = [];
  const merge = (before: unknown, ours: unknown, theirs: unknown, path: string): unknown => {
    if (equal(ours, before)) return theirs;
    if (equal(theirs, before) || equal(ours, theirs)) return ours;
    if (record(before) && record(ours) && record(theirs)) {
      const result: Record<string, unknown> = {};
      for (const key of new Set([...Object.keys(before), ...Object.keys(ours), ...Object.keys(theirs)])) {
        const value = merge(before[key], ours[key], theirs[key], path ? `${path}.${key}` : key);
        if (value !== undefined) result[key] = value;
      }
      return result;
    }
    if (Array.isArray(before) && Array.isArray(ours) && Array.isArray(theirs) && keyed(before) && keyed(ours) && keyed(theirs)) {
      const previous = new Map(before.map((item) => [item.id, item]));
      const left = new Map(ours.map((item) => [item.id, item]));
      const right = new Map(theirs.map((item) => [item.id, item]));
      return [...new Set([...theirs.map((item) => item.id), ...ours.map((item) => item.id)])].flatMap((id) => {
        const value = merge(previous.get(id), left.get(id), right.get(id), `${path}[${id}]`);
        return value === undefined ? [] : [value];
      });
    }
    conflicts.push(path || "workspace");
    return ours;
  };
  return { value: merge(base, local, remote, "") as T, conflicts };
}
