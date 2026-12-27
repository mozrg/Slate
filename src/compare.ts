export interface Item { name: string; version: string; projectId: string | null; fileName: string }

/** Matches by catalogue project where known, otherwise by name. */
export function compareContent(a: Item[], b: Item[]) {
  const key = (i: Item) => i.projectId ?? i.name.toLowerCase();
  const right = new Map(b.map(i => [key(i), i]));
  const left = new Set(a.map(key));
  return {
    onlyA: a.filter(i => !right.has(key(i))).map(i => i.name),
    onlyB: b.filter(i => !left.has(key(i))).map(i => i.name),
    changed: a.flatMap(i => {
      const other = right.get(key(i));
      return other && other.version !== i.version ? [`${i.name}: ${i.version} → ${other.version}`] : [];
    }),
  };
}
