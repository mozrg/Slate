import { forwardRef, useImperativeHandle, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { baseName, narrow, nextRound, problems, type ModInfo } from "../bisect";
import type { Instance } from "../types";

export interface ModHelperHandle {
  precheck: (instance: Instance) => Promise<boolean>;
  start: (instanceId: string) => void;
}
interface Search { instanceId: string; original: string[]; suspects: string[]; testing: string[]; done?: boolean }
interface Props {
  instances: Instance[];
  launch: (instance: Instance, server?: string, mode?: string) => void;
  notify: (message: string, kind?: "error") => void;
}

const KEY = "slate-mod-search";
const load = (): Search | null => {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "null"); } catch { return null; }
};
const graph = (instanceId: string) => invoke<ModInfo[]>("mod_graph", { instanceId });
const apply = (instanceId: string, enabled: string[], backupWorlds = false) =>
  invoke("set_enabled_mods", { instanceId, enabled, backupWorlds });
const button = "rounded-lg bg-white/10 px-3 py-1.5 hover:bg-white/15 disabled:opacity-40 cursor-pointer";

export const ModHelper = forwardRef<ModHelperHandle, Props>(({ instances, launch, notify }, ref) => {
  const [search, setSearch] = useState<Search | null>(load);
  const [busy, setBusy] = useState(false);
  const [warning, setWarning] = useState<{ list: string[]; answer: (go: boolean) => void } | null>(null);

  const save = (next: Search | null) => {
    setSearch(next);
    if (next) localStorage.setItem(KEY, JSON.stringify(next));
    else localStorage.removeItem(KEY);
  };
  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    try { await task(); } catch (e) { notify(String(e), "error"); } finally { setBusy(false); }
  };

  useImperativeHandle(ref, () => ({
    precheck: async (instance) => {
      // A search deliberately runs incomplete mod sets. A failed check never blocks the game.
      if (instance.loader === "vanilla" || load()) return true;
      const list = await graph(instance.id).then(problems).catch(() => []);
      return list.length === 0 || new Promise<boolean>(answer => setWarning({ list, answer }));
    },
    start: (instanceId) => {
      if (load()) return notify("Поиск уже идёт: завершите или отмените его", "error");
      void run(async () => {
        const mods = await graph(instanceId);
        const original = mods.filter(m => m.enabled).map(m => baseName(m.fileName));
        if (original.length < 2) return notify("Для поиска нужно хотя бы два включённых мода", "error");
        const testing = nextRound(mods, original);
        // Saved first, so the original set can be restored even if switching fails halfway.
        save({ instanceId, original, suspects: original, testing });
        await apply(instanceId, testing, true);
      });
    },
  }));

  const answer = (crashed: boolean) => run(async () => {
    if (!search) return;
    const suspects = narrow(search.suspects, search.testing, crashed);
    const mods = await graph(search.instanceId);
    const testing = suspects.length > 1 ? nextRound(mods, suspects) : [];
    // Stop when dependencies no longer allow the group to be split.
    const done = suspects.length <= 1 || suspects.every(s => testing.includes(s));
    await apply(search.instanceId, done ? search.original : testing);
    save({ ...search, suspects, testing, done });
  });
  const cancel = () => run(async () => {
    if (!search) return;
    if (!search.done) await apply(search.instanceId, search.original);
    save(null);
  });

  const instance = instances.find(i => i.id === search?.instanceId);
  const close = (go: boolean) => { warning?.answer(go); setWarning(null); };

  return <>
    {warning && <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-6">
      <div className="w-full max-w-lg rounded-xl bg-[#19191b] border border-white/10 p-5 text-[13px] text-[#ededed]">
        <strong>Сборка может не запуститься</strong>
        <ul className="my-3 max-h-60 overflow-auto space-y-1 text-white/70 break-all">
          {warning.list.map(item => <li key={item}>{item}</li>)}
        </ul>
        <div className="flex justify-end gap-2">
          <button className={button} onClick={() => close(false)}>Отмена</button>
          <button className={button} onClick={() => close(true)}>Всё равно запустить</button>
        </div>
      </div>
    </div>}
    {search && <div className="fixed bottom-4 right-4 z-40 w-[380px] rounded-xl bg-[#19191b] border border-white/15 p-4 text-[12px] text-[#ededed] shadow-xl">
      <strong>Поиск проблемного мода{instance ? ` · ${instance.name}` : ""}</strong>
      {search.done ? <p className="mt-2 text-white/70 break-all">
        {search.suspects.length
          ? `Подозреваемые: ${search.suspects.join(", ")}. Исходный набор модов восстановлен.`
          : "Виновник не найден: возможно, дело не в одном моде. Исходный набор восстановлен."}
      </p> : <p className="mt-2 text-white/70">
        Осталось подозреваемых: {search.suspects.length}. Запустите игру и отметьте результат. Копия миров сделана, но важные миры не открывайте.
      </p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {!search.done && <>
          <button className={button} disabled={busy || !instance || instance.isRunning} onClick={() => instance && launch(instance)}>Запустить</button>
          <button className={button} disabled={busy} onClick={() => answer(true)}>Вылетело</button>
          <button className={button} disabled={busy} onClick={() => answer(false)}>Работает</button>
        </>}
        <button className={button} disabled={busy} onClick={cancel}>{search.done ? "Закрыть" : "Отменить"}</button>
      </div>
    </div>}
  </>;
});
