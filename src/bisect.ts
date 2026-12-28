import { translators } from "./translate";
export interface ModInfo {
  fileName: string; enabled: boolean;
  ids: string[]; provides: string[]; requires: string[];
}
export const baseName = (file: string) => file.replace(/\.disabled$/, "");
const BUILTIN = ["minecraft", "forge", "neoforge", "java", "fabricloader", "fabric-loader", "quilt_loader"];

/** Duplicate ids and missing required dependencies among enabled mods. */
export function problems(mods: ModInfo[], tr = translators.ru) {
  const on = mods.filter(m => m.enabled);
  const have = new Set([...BUILTIN, ...on.flatMap(m => m.provides)]);
  const out: string[] = [];
  const owners = new Map<string, string[]>();
  for (const m of on) for (const id of new Set(m.ids)) owners.set(id, [...(owners.get(id) ?? []), m.fileName]);
  for (const [id, files] of owners) if (files.length > 1) out.push(tr("Мод «{0}» установлен дважды: {1}", id, files.join(", ")));
  for (const m of on) for (const id of new Set(m.requires))
    if (!have.has(id)) out.push(tr("{0}: не найдена зависимость «{1}»", m.fileName, id));
  return out;
}

/** Half of the suspects plus everything they need to load. */
export function nextRound(mods: ModInfo[], suspects: string[]) {
  const enabled = new Set(suspects.slice(0, Math.ceil(suspects.length / 2)));
  const queue = [...enabled];
  while (queue.length) {
    const name = queue.pop();
    const mod = mods.find(m => baseName(m.fileName) === name);
    for (const id of mod?.requires ?? []) {
      const dep = mods.find(m => m.provides.includes(id));
      if (dep && !enabled.has(baseName(dep.fileName))) {
        enabled.add(baseName(dep.fileName));
        queue.push(baseName(dep.fileName));
      }
    }
  }
  return [...enabled];
}

export function narrow(suspects: string[], enabled: string[], crashed: boolean) {
  return suspects.filter(s => enabled.includes(s) === crashed);
}

/** Enabled mods named by the stack trace, in order of appearance. */
export function suspects(report: string, mods: ModInfo[]) {
  // "System Details" lists every installed mod, so it says nothing about the culprit.
  const trace = report.split("-- System Details --")[0];
  const pattern = /TRANSFORMER\/([a-z0-9_-]+)[@.]|from mod ([a-z0-9_-]+)|\[([^\[\]\n%!/]+\.jar)[%!:]/gi;
  const found = new Set<string>();
  for (const [, id, mixin, jar] of trace.matchAll(pattern)) {
    const mod = mods.find(m => m.enabled && (jar ? m.fileName === jar
      : !BUILTIN.includes(id ?? mixin) && m.ids.includes(id ?? mixin)));
    if (mod) found.add(mod.fileName);
  }
  return [...found].slice(0, 3);
}
