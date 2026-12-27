import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { api } from "../api";
import type { CoopStatus, Instance } from "../types";

const btn =
  "px-3 py-2 rounded-lg text-[13px] bg-white/5 hover:bg-white/10 disabled:opacity-40 cursor-pointer";
const field = "px-3 py-2 rounded-lg border border-white/10 bg-black/20 text-[13px] min-w-0 flex-1";
interface Match {
  name: string;
  count: number;
  changes: string[];
}
interface Room {
  name: string;
  room: string;
  at: number;
}
type Props = {
  active: Instance;
  status: CoopStatus;
  joined: (v: CoopStatus) => void;
  launch: (i: Instance, address: string) => void;
  imported: (i: Instance) => void;
};
export function Friends({ active, status, joined, launch, imported }: Props) {
  const instanceId = active.id;
  const [names, save] = useState<string[]>(() => JSON.parse(localStorage.getItem("slate.contacts") || "[]"));
  const [history, setHistory] = useState<Room[]>(() =>
    JSON.parse(localStorage.getItem("slate.rooms") || "[]"),
  );
  const [name, setName] = useState("");
  const [invite, setInvite] = useState("");
  const [message, tell] = useState("");
  const [match, show] = useState<Match>();
  const [busy, wait] = useState(false);
  const [linked, link] = useState<string[]>([]);
  const [states, update] = useState<Record<string, string>>({});
  const social = <T,>(action: string, name?: string, code?: string) =>
    invoke<T>("social", { action, name, code });
  useEffect(() => {
    void social<string[]>("list")
      .then(link)
      .catch(() => {});
    const load = () => {
      const value = sessionStorage.getItem("slate.invitation");
      if (!value) return;
      sessionStorage.removeItem("slate.invitation");
      const incoming = JSON.parse(value);
      setInvite(incoming.code);
      setName(incoming.name);
      const panel = document.getElementById("slate-friends") as HTMLDetailsElement | null;
      if (panel) panel.open = true;
    };
    load();
    window.addEventListener("slate-invitation", load);
    return () => window.removeEventListener("slate-invitation", load);
  }, []);
  useEffect(() => {
    let active = true;
    const refresh = () =>
      linked.forEach((n) =>
        social("ping", n)
          .then(() => {
            if (active) update((old) => ({ ...old, [n]: "В сети" }));
          })
          .catch(() => {
            if (active) update((old) => ({ ...old, [n]: "Нет ответа" }));
          }),
      );
    refresh();
    const timer = setInterval(refresh, 30000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [linked]);
  const [owner, remember] = useState(() => sessionStorage.getItem("slate.friend") || "");
  const [ticket, pack] = [
    invite
      .trim()
      .split(/\s+/)
      .find((s) => s.startsWith("SLATE-") && !s.startsWith("SLATE-PACK-") && !s.startsWith("SLATE-ID-")),
    invite
      .trim()
      .split(/\s+/)
      .find((s) => s.startsWith("SLATE-PACK-")),
  ];
  useEffect(() => {
    show(undefined);
    tell("");
  }, [invite, instanceId]);
  function contacts(list: string[]) {
    save(list);
    localStorage.setItem("slate.contacts", JSON.stringify(list));
  }
  async function run(fn: () => Promise<void>) {
    wait(true);
    tell("");
    try {
      await fn();
    } catch (e) {
      tell(String(e));
    } finally {
      wait(false);
    }
  }
  async function copy(room = false) {
    const code = await invoke<string>("exchange", { instanceId, action: "copy" });
    await navigator.clipboard.writeText(room ? status.inviteCode + "\n" + code : code);
    tell(room ? "Приглашение скопировано. Отправьте его другу лично." : "Код сборки скопирован");
  }
  async function compare() {
    const report = await invoke<Match>("exchange", { instanceId, action: "compare", code: pack });
    show(report);
    return report;
  }
  async function connect() {
    if (pack && (await compare()).changes.length) return;
    const next = await api.coopJoinRoom(ticket!);
    joined(next);
    remember(name);
    sessionStorage.setItem("slate.friend", name);
    const item = { name, room: next.roomName, at: Date.now() };
    const list = [item, ...history].slice(0, 12);
    setHistory(list);
    localStorage.setItem("slate.rooms", JSON.stringify(list));
    if (next.localPort && !active.isRunning) launch(active, "127.0.0.1:" + next.localPort);
  }
  return (
    <details
      id="slate-friends"
      className="bg-[#19191b] border border-white/10 rounded-[14px] p-4 text-[13px]"
    >
      <summary className="cursor-pointer font-medium">Друзья и обмен сборками · {active.name}</summary>
      <div className="mt-4 space-y-3">
        <div className="flex gap-2">
          <input
            className={field}
            placeholder="Имя друга"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={48}
          />
          <button
            className={btn}
            disabled={!name.trim() || names.includes(name.trim())}
            onClick={() => contacts([...names, name.trim()])}
          >
            Добавить друга
          </button>
        </div>
        <p className="text-white/60">
          Для статуса и прямых приглашений обменяйтесь личными кодами. Введите имя, вставьте код друга в поле
          ниже и привяжите его. Связь действует до выхода из Slate.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            className={btn}
            disabled={busy}
            onClick={() =>
              run(async () => {
                await navigator.clipboard.writeText(await social<string>("copy"));
                tell("Личный код скопирован");
              })
            }
          >
            Скопировать мой код
          </button>
          <button
            className={btn}
            disabled={busy || !name.trim() || !invite.trim().startsWith("SLATE-ID-")}
            onClick={() =>
              run(async () => {
                const n = name.trim();
                await social("link", n, invite);
                contacts([...new Set([...names, n])]);
                link(await social<string[]>("list"));
                setInvite("");
              })
            }
          >
            Привязать код друга
          </button>
          <button
            className={btn}
            disabled={busy}
            onClick={() =>
              run(async () => {
                await social("stop");
                link([]);
                tell("Связь выключена, старый код недействителен");
              })
            }
          >
            Отключить связь
          </button>
        </div>
        {names.map((n) => (
          <div key={n} className="flex items-center gap-2">
            <button className={btn} onClick={() => setName(n)}>
              {n}
            </button>
            <span className="mr-auto text-white/60">
              {status.mode === "guest" && owner === n
                ? "В одной комнате"
                : linked.includes(n)
                  ? states[n] || "Проверяем…"
                  : "Нет связи"}
            </span>
            {status.mode === "host" && linked.includes(n) && (
              <button
                className={btn}
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await social("invite", n);
                    tell("Приглашение доставлено");
                  })
                }
              >
                Пригласить
              </button>
            )}
            <button
              className={btn}
              onClick={() =>
                run(async () => {
                  await social("remove", n);
                  link(linked.filter((v) => v !== n));
                  contacts(names.filter((v) => v !== n));
                })
              }
            >
              Удалить
            </button>
          </div>
        ))}
        <p className="text-white/60">
          Код содержит версию игры, загрузчик, разрешение окна, объём памяти и список активных модов.
          Устанавливайте сборки только от знакомых. Для модов вне Modrinth используйте экспорт .mrpack.
        </p>
        <div className="flex flex-wrap gap-2">
          <button className={btn} disabled={busy} onClick={() => run(() => copy())}>
            Скопировать код сборки
          </button>
          {status.mode === "host" && (
            <button className={btn} disabled={busy} onClick={() => run(() => copy(true))}>
              Приглашение со сборкой
            </button>
          )}
        </div>
        <textarea
          className={field + " w-full h-20"}
          placeholder="Код друга, сборки или приглашение"
          value={invite}
          onChange={(e) => setInvite(e.target.value)}
        />
        <div className="flex flex-wrap gap-2">
          <button
            className={btn}
            disabled={busy || !pack}
            onClick={() =>
              run(async () => {
                await compare();
              })
            }
          >
            Сравнить сборки
          </button>
          {match && (
            <button
              className={btn}
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const inst = await invoke<Instance>("exchange", {
                    instanceId,
                    action: "import",
                    code: pack,
                  });
                  imported(inst);
                })
              }
            >
              Создать отдельную сборку · {match.name} ({match.count})
            </button>
          )}
          {status.mode === "idle" && (
            <button className={btn} disabled={busy || !ticket} onClick={() => run(connect)}>
              {active.isRunning ? "Подключить комнату" : "Подключиться и запустить игру"}
            </button>
          )}
          {status.mode === "guest" && status.localPort && !active.isRunning && (
            <button className={btn} onClick={() => launch(active, "127.0.0.1:" + status.localPort)}>
              Войти в мир
            </button>
          )}
        </div>
        {match && (
          <div className="max-h-44 overflow-auto">
            {match.changes.length
              ? match.changes.map((v, i) => <div key={i}>{v}</div>)
              : "Версии и активные моды совпадают"}
          </div>
        )}
        <div role="status">{busy ? "Проверяем…" : message}</div>
        {!!history.length && (
          <details>
            <summary className="cursor-pointer">История комнат</summary>
            {history.map((v) => (
              <p key={v.at}>
                {new Date(v.at).toLocaleString()} · {v.room} {v.name}
              </p>
            ))}
            <button
              className={btn}
              onClick={() => {
                localStorage.removeItem("slate.rooms");
                setHistory([]);
              }}
            >
              Очистить
            </button>
          </details>
        )}
      </div>
    </details>
  );
}
