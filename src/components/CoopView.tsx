import { Language, translators, type Translate, translate } from "../translate";
import React, { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Ellipsis, Plus, Users } from "lucide-react";
import { api, isTauri } from "../api";
import type { CoopPlayer, CoopStatus, Instance, LanguageCode } from "../types";
import type { LocaleStrings } from "../i18n";
import { SlateSegmented } from "./SlateUI";
import { formatBytes } from "../utils/format";
import { btn, card, field, Friends, primary } from "./Friends";
import { guides } from "./coopGuides";
import { selectNetwork, selectedNetwork, type Network } from "../network";
import { LivePort, NetworkPanel } from "./NetworkPanel";
import { RoomForm } from "./RoomForm";
import { menu } from "./WorkspaceUI";
import { askConfirm, SlateDialog } from "./Dialog";
import {
  clearRoom,
  connections,
  currentGuest,
  displayName,
  hosted,
  nextRoomName,
  saveHostedRoom,
  invitations,
  readList,
  type HostedRoom,
} from "../rooms";

interface Props {
  network?: Network;
  lang: LanguageCode;
  t: LocaleStrings;
  status: CoopStatus;
  detectedLanPort: number | null;
  activeInstance: Instance | null;
  instances?: Instance[];
  playerName: string;
  preparing: boolean;
  refreshed: () => Promise<void>;
  launch: (i: Instance, address: string) => void;
  imported: (i: Instance) => void;
  onStatusChanged: (st: CoopStatus) => void;
}
type Difference =
  | { kind: "version"; version: string }
  | { kind: "missing"; name: string; side: string | null }
  | { kind: "extra"; name: string };

interface Match {
  name: string;
  count: number;
  changes: Difference[];
  compatible: boolean;
  revision: string;
}
type Tab = "play" | "rooms" | "friends" | "packs" | "help";

const exchange = <T,>(instanceId: string, action: string, code?: string, expected?: string) =>
  invoke<T>("exchange", { instanceId, action, code, expected, required: readList("required:" + instanceId) });
const minutes = (from: number, tr: Translate) => {
  const m = Math.max(0, Math.floor((Date.now() / 1000 - from) / 60));
  return m < 1 ? tr("только что") : m < 60 ? tr("{0} мин", m) : tr("{0} ч {1} мин", Math.floor(m / 60), m % 60);
};
const quality = (p: CoopPlayer, tr: Translate) =>
  p.ping === null
    ? ""
    : tr("{0} мс · {1} · {2}", p.ping, p.ping < 80 ? tr("отлично") : p.ping < 160 ? tr("нормально") : tr("высокая задержка"), p.direct ? tr("напрямую") : tr("через ретранслятор"));

function History({ lang, roomKey, online = [] }: { lang: LanguageCode; roomKey?: string | null; online?: CoopPlayer[] }) {
  const tr = translators[lang];
  const past = connections(roomKey ?? undefined).filter(
    (p) => !online.some((o) => o.id === p.id && o.joinedAt === p.joinedAt),
  );
  if (!past.length) return null;
  return (
    <details className="text-[12px] text-white/60">
      <summary className="cursor-pointer hover:text-white">{tr("История подключений ·")} {past.length}</summary>
      <div className="max-h-44 overflow-y-auto mt-2">
        {past.map((p) => (
          <div key={p.joinedAt + ":" + p.id} className="py-1 break-words">
            <b className="text-white/85">{p.name}</b> · {new Date(p.joinedAt * 1000).toLocaleString(lang)}
            {p.host ? tr(" · хозяин") : p.pending ? tr(" · запрос") : quality(p, tr) && " · " + quality(p, tr)}
          </div>
        ))}
      </div>
    </details>
  );
}

export const CoopView: React.FC<Props> = ({
  t,
  lang,
  status, network,
  detectedLanPort,
  activeInstance,
  instances = activeInstance ? [activeInstance] : [],
  playerName,
  launch,
  imported,
  onStatusChanged,
  preparing,
  refreshed,
}) => {
  const tr = translators[lang];
  const hosting = status.mode === "host";
  function describe(change: Difference) {
    if (change.kind === "version") return tr("Нужна версия {0}", change.version);
    if (change.kind === "extra") return tr("Лишний: {0}", change.name);
    const side = change.side ? translate(lang, change.side) : tr("Сторона неизвестна");
    return tr("Отсутствует: {0} · {1}", change.name, side);
  }
  const active = hosting || status.mode === "guest";
  const [rooms, saveRooms] = useState(hosted);
  const [tab, setTab] = useState<Tab>(() =>
    active || network || rooms.length || invitations().length ? "rooms" : "play",
  );
  const [editing, edit] = useState<HostedRoom>();
  const [alias, setAlias] = useState(() => displayName(playerName));
  const name = alias.trim() || playerName;
  const [preview, review] = useState<{
    code: string;
    pack?: string;
    warning: string;
    diff?: Match;
    instanceId?: string;
  }>();
  const [code, setCode] = useState("");
  const savedInvites = invitations().filter(
    (i) =>
      (!status.deletedRoom || status.deletedRoom !== i.key) &&
      !(status.mode === "guest" && ((i.key && i.key === status.roomKey) || i.code === status.inviteCode)),
  );
  const otherRooms = rooms.filter(r => !r.key || (r.key !== network?.key && (!hosting || r.key !== status.roomKey)));
  const [formError, setFormError] = useState("");
  const [packCode, setPackCode] = useState("");
  const [match, setMatch] = useState<Match | null>(null);
  const [roomDiff, setRoomDiff] = useState<Match | null>(null);
  const [revision, rescan] = useState(0);
  const [queued, queue] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [message, tell] = useState("");

  useEffect(() => {
    saveRooms(hosted());
    if (active) setTab("rooms");
  }, [status.mode, status.roomKey]);
  useEffect(() => {
    setMatch(null);
    review(undefined);
  }, [activeInstance?.id]);
  useEffect(() => {
    const take = () => {
      const value = sessionStorage.getItem("slate.invitation");
      if (!value) return;
      sessionStorage.removeItem("slate.invitation");
      const incoming = JSON.parse(value).code;
      setCode(incoming);
      if (status.mode !== "host" && status.mode !== "guest") join(incoming);
      setTab("play");
    };
    take();
    window.addEventListener("slate-invitation", take);
    return () => window.removeEventListener("slate-invitation", take);
  }, [status.mode, activeInstance?.id, name]);
  // A guest sees right away how their pack differs from the host's.
  useEffect(() => {
    setRoomDiff(null);
    if (status.mode !== "guest" || !status.pack || !activeInstance) return;
    let current = true;
    exchange<Match>(activeInstance.id, "compare", status.pack)
      .then((m) => {
        if (current) setRoomDiff(m);
      })
      .catch((e) => {
        if (current) tell(translate(lang, String(e)));
      });
    return () => {
      current = false;
    };
  }, [status.mode, status.pack, activeInstance?.id, revision, activeInstance?.isRunning]);

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    tell("");
    try {
      await task();
    } catch (e) {
      tell(translate(lang, String(e)));
    } finally {
      setBusy(false);
    }
  };
  const copy = (text: string, done: string) =>
    run(async () => {
      await navigator.clipboard.writeText(text);
      tell(done);
    });
  const saveRoom = (room: HostedRoom, open: boolean) =>
    run(async () => {
      setFormError("");
      try {
        if (open && active) throw Error(tr("Сначала завершите текущее подключение."));
        if (open) {
          const pack = room.instanceId
            ? await exchange<string>(room.instanceId, "copy").catch(() => null)
            : null;
          const st = await api.coopStartHost(
            room.port ?? 0,
            room.name,
            name,
            room.places,
            room.approval,
            pack,
            room.id,
          );
          room = { ...room, key: st.roomKey ?? room.key };
          onStatusChanged(st);
          if (room.instanceId && !pack) tell(tr("Комната открыта. Список модов пока недоступен."));
        } else {
          tell(
            editing
              ? tr("Настройки комнаты сохранены")
              : tr("Комната «") + room.name + tr("» создана. Доступ пока закрыт."),
          );
        }
        saveRooms(saveHostedRoom(room));
        edit(undefined);
        setTab("rooms");
      } catch (e) {
        if (editing) setFormError(translate(lang, String(e)));
        else throw e;
      }
    });
  const remove = (room: HostedRoom) =>
    run(async () => {
      if (
        !(await askConfirm(
          tr("Удалить комнату «") +
            room.name +
            tr("» и её историю подключений? ") +
            (hosting && room.key === status.roomKey ? tr("Игроки отключатся. ") : "") +
            (room.key ? tr("Приглашение перестанет работать. ") : "") +
            tr("Мир Minecraft сохранится."),
          tr("Удалить"),
          true,
        ))
      )
        return;
      if (isTauri()) await invoke("coop_delete_room", { roomId: room.id });
      else if (hosting && room.key === status.roomKey) onStatusChanged(await api.coopStop());
      const next = hosted().filter((r) => r.id !== room.id);
      localStorage.setItem("slate.rooms", JSON.stringify(next));
      if (room.key === selectedNetwork()) selectNetwork(null);
      if (room.key) clearRoom(room.key);
      saveRooms(next);
      tell(tr("Комната удалена"));
    });
  const connect = async (value: string) => {
    if (active) throw Error(tr("Сначала завершите текущее подключение."));
    if (selectedNetwork()) selectNetwork(null);
    onStatusChanged(await api.coopJoinRoom(value.trim(), name));
    setTab("rooms");
    review(undefined);
  };
  const join = (value: string, fromRooms = false) => {
    if (active) return;
    if (!fromRooms) setTab("play");
    setCode(value);
    review(undefined);
    void run(async () => {
      let pack: string | null = null;
      try {
        pack = await invoke<string | null>("room_preview", { code: value });
        if (pack && !activeInstance) {
          review({code:value,pack,warning:tr("У друга есть сборка. Скачайте её перед входом.")});
          return;
        }
        if (!activeInstance || !pack) {
          review({ code: value, warning: tr("У комнаты или игрока нет данных о сборке.") });
          return;
        }
        const diff = await exchange<Match>(activeInstance.id, "compare", pack);
        if (diff.changes.length) {
          review({
            code: value,
            pack,
            diff,
            instanceId: activeInstance.id,
            warning: diff.changes.map(describe).join("\n"),
          });
          return;
        }
      } catch {
        review({ code: value, pack: pack ?? undefined, warning: tr("Проверка недоступна. Убедитесь, что версии игры и моды совпадают.") });
        return;
      }
      await connect(value);
    });
  };
  const player = (id: number, accept: boolean) =>
    run(async () => {
      await invoke("coop_player", { id, accept });
    });

  const players = status.players ?? [];
  const waiting = players.some((p) => p.pending);
  const me = status.mode === "guest" ? currentGuest(status, name) : undefined;
  const myRoom = rooms.find((r) => !!r.key && r.key === status.roomKey);
  const address = "127.0.0.1:" + status.localPort;
  const ready =
    status.mode === "guest" && status.targetPort !== 0 && !!status.localPort && !me?.pending && (status.selfId == null || !!me);
  useEffect(() => {
    if (!queued) return;
    if (!ready || !activeInstance || queued !== activeInstance.id + ":" + address) {
      queue(undefined);
      return;
    }
    if (!activeInstance.isRunning && !preparing) {
      queue(undefined);
      launch(activeInstance, address);
    }
  }, [queued, ready, activeInstance?.id, activeInstance?.isRunning, address, preparing]);
  function syncButton(diff: Match, pack: string, invite?: string) {
    if (!activeInstance || !diff.compatible || !diff.changes.length) return null;
    return (
      <button
        className={primary}
        disabled={busy || preparing || activeInstance.isRunning}
        onClick={() =>
          run(async () => {
            await exchange(activeInstance.id, "sync", pack, diff.revision);
            await refreshed();
            const verified = await exchange<Match>(activeInstance.id, "compare", pack);
            if (tab === "packs") setMatch(verified);
            if (invite && verified.changes.length) {
              review({ code: invite, pack, diff: verified, instanceId: activeInstance.id,
                warning: verified.changes.map(describe).join("\n") });
            }
            rescan((n) => n + 1);
            if (!verified.compatible || verified.changes.length) {
              tell(tr("После синхронизации остались различия. Проверьте список модов."));
              return;
            }
            tell(tr("Моды синхронизированы. Настройки и миры сохранены."));
            if (invite) await connect(invite);
          })
        }
      >
        {activeInstance.isRunning
          ? tr("Для обновления закройте игру")
          : invite
            ? tr("Обновить и войти")
            : tr("Синхронизировать моды")}
      </button>
    );
  }
  const guide = guides[lang];
  const compatibility = !active && preview && preview.code === code && (
    <div className="space-y-2">
      <strong>{tr("Проверка совместимости")}{preview.diff ? " · "+preview.diff.name+" ("+preview.diff.count+")" : ""}</strong>
      <p className="max-h-40 overflow-auto whitespace-pre-line text-orange-200">{preview.warning}</p>
      {preview.diff?.compatible && (
        <p className="text-white/60">
          {tr("В «")}{activeInstance?.name}{tr("» лишние моды будут удалены с возможностью отката. Миры и настройки сохранятся. Обновляйте только от знакомых.")}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {preview.pack && <button className={primary} disabled={busy} onClick={()=>run(async()=>{
          const inst=await exchange<Instance>(activeInstance?.id ?? crypto.randomUUID(),"import",preview.pack!);
          await imported(inst);
          await connect(preview.code);
        })}>{tr("Скачать сборку и войти")}</button>}
        {preview.pack &&
          preview.diff &&
          preview.instanceId === activeInstance?.id &&
          syncButton(preview.diff, preview.pack, code)}
        <button disabled={busy} className={btn} onClick={() => run(() => connect(code))}>
          {tr("Войти всё равно")}
        </button>
        {preview.pack && <p className="text-xs text-white/55">{tr("Отдельная сборка с версией игры, загрузчиком и модами с Modrinth. Ваши миры и файлы не изменятся.")}</p>}
      </div>
    </div>
  );
  function configure(room: HostedRoom) {
    setFormError("");
    edit(room);
  }
  function roomMenu(room: HostedRoom) {
    return (
      <button
        className={btn}
        aria-label={tr("Действия с комнатой «") + room.name + "»"}
        aria-haspopup="menu"
        disabled={busy}
        onClick={(event) => menu(event, [[tr("Удалить комнату"), () => remove(room)]])}
      >
        <Ellipsis size={16} />
      </button>
    );
  }
  const formProps = {
    defaultName: nextRoomName(rooms, activeInstance?.name),
    instances,
    activeInstance,
    detectedLanPort: active ? null : detectedLanPort,
    active,
    busy,
    save: saveRoom,
  };

  return (
    <Language.Provider value={lang}>
    <div className="coop-screen h-full overflow-y-auto px-8 py-6 animate-page-enter">
      <div className="max-w-[900px] mx-auto space-y-4 pb-8 text-[13px] text-[#ededed]">
        <div>
          <h1 className="text-[28px] font-medium">{t.coop.title}</h1>
          <p className="text-[#a1a1a6]">{t.coop.subtitle}</p>
        </div>
        <SlateSegmented<Tab>
          value={tab}
          onChange={(value) => {
            tell("");
            setTab(value);
          }}
          options={[
            { value: "play", label: tr("Играть") },
            { value: "rooms", label: tr("Сети") },
            { value: "friends", label: tr("Друзья") },
            { value: "packs", label: tr("Сборки") },
            { value: "help", label: tr("Помощь") },
          ]}
        />

        <div key={tab} className="space-y-4 animate-slate-enter">
        {message && (
          <p role="status" className="text-white/80 break-words">
            {message}
          </p>
        )}
        {tab === "play" && (
          <>
            <div className="flex items-center flex-wrap gap-3">
              <label htmlFor="coop-name" className="text-white/70">
                {active ? tr("Имя для следующего входа") : tr("Имя в комнате")}
              </label>
              <input
                id="coop-name"
                className={field + " max-w-52"}
                value={alias}
                maxLength={32}
                placeholder={playerName}
                disabled={busy}
                onChange={(e) => {
                  setAlias(e.target.value);
                  localStorage.setItem("roomDisplayName", e.target.value);
                }}
              />
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <section className={card}>
                <strong>{tr("Создать сеть")}</strong>
                <p className="text-white/60">
                  {active
                    ? tr("Новая сеть сохранится офлайн.")
                    : detectedLanPort
                      ? tr("Обнаружен мир в локальной сети.")
                      : tr("В игре нажмите Esc → Открыть для сети. Порт подставится сам.")}
                </p>
                <RoomForm {...formProps} key={activeInstance?.id} />
              </section>
              <section className={card}>
                <div className="flex items-center justify-between gap-2">
                  <strong>{t.coop.joinTitle}</strong>
                  <span className="text-white/60 truncate">{activeInstance?.name}</span>
                </div>
                {compatibility}
                {active ? (
                  <p className="text-white/60">
                    {tr("Для подключения к другу сначала")}{" "}
                    {tr("выйдите из текущей комнаты")} {tr("на вкладке «Сети».")}
                  </p>
                ) : (
                  <p className="text-white/60">
                    {tr("Вставьте код приглашения или зайдите к другу из раздела «Друзья».")}
                  </p>
                )}
                <textarea
                  className={field + " h-28"}
                  placeholder="SLATE-…"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
                {active ? (
                  <button className={btn + " w-full"} onClick={() => setTab("rooms")}>
                    {tr("К текущей комнате")}
                  </button>
                ) : (
                  <button
                    className={primary + " w-full"}
                    disabled={busy || !code.trim()}
                    onClick={() => join(code.trim().split(/\s+/)[0])}
                  >
                    {busy ? tr("Подключаемся…") : tr("Подключиться")}
                  </button>
                )}
              </section>
            </div>
          </>
        )}

        {tab === "rooms" && (
          <>
            <div className="flex items-center justify-between flex-wrap gap-2">
              <strong className="text-[15px] font-medium">
                {tr("Мои сети")}
              </strong>
              <button
                className={btn}
                disabled={busy}
                onClick={() => {
                  tell("");
                  setTab("play");
                }}
              >
                <Plus size={15} />
                {tr("Создать сеть")}
              </button>
            </div>
            {active && (
              <>
                <section className={card}>
                  <div className="flex items-center gap-3 flex-wrap">
                    <div className="mr-auto">
                      <h2 className="text-[20px] font-medium">{status.roomName}</h2>
                      <span className="text-[#4cc38a]">
                        {tr("В сети")}
                      </span>
                    </div>
                    {hosting && status.inviteCode && (
                      <button
                        className={primary}
                        onClick={() => copy(status.inviteCode!, tr("Приглашение скопировано"))}
                      >
                        {tr("Скопировать приглашение")}
                      </button>
                    )}
                    {!hosting && status.targetPort !== 0 && (
                      <button
                        className={primary}
                        disabled={busy || preparing || !ready || !activeInstance}
                        onClick={() => {
                          if (!activeInstance) return;
                          if (activeInstance.isRunning)
                            queue(queued ? undefined : activeInstance.id + ":" + address);
                          else launch(activeInstance, address);
                        }}
                      >
                        {queued ? tr("Отменить вход") : preparing ? tr("Запуск…") : tr("Зайти на сервер")}
                      </button>
                    )}
                    <button
                      className={btn}
                      disabled={busy}
                      onClick={() => run(async () => {
                        selectNetwork(null);
                        onStatusChanged(await api.coopStop());
                      })}
                    >
                      {tr("Перейти офлайн")}
                    </button>
                    {hosting && myRoom && roomMenu(myRoom)}
                  </div>
                  {hosting && status.roomKey && <LivePort key={status.roomKey} port={status.targetPort ?? 0}
                    busy={busy} detected={detectedLanPort} apply={port=>run(async()=>{
                      const next = isTauri() ? await invoke<CoopStatus>("coop_port", {key:status.roomKey,port}) : {...status,targetPort:port};
                      onStatusChanged(next);
                      if (myRoom) saveRooms(saveHostedRoom({...myRoom,port:port || undefined}));
                    })}/>}
                  {!hosting && status.targetPort === 0 && <p className="text-white/60">{tr("Мир пока не подключён")}</p>}
                  {!hosting && (status.targetPort !== 0 || me?.pending) && (
                    <div className="flex items-center flex-wrap gap-2 text-white/70">
                      {me?.pending ? (
                        tr("Ждём, пока хозяин разрешит вход…")
                      ) : (
                        <>
                          <b className="font-mono-num text-[#4cc38a]">{address}</b>
                          <button
                            className={btn}
                            disabled={busy}
                            onClick={() => copy(address, tr("Адрес скопирован"))}
                          >
                            {tr("Скопировать IP")}
                          </button>
                          <span className="ml-auto">{activeInstance?.name ?? tr("Сначала создайте сборку")}</span>
                        </>
                      )}
                    </div>
                  )}
                  {!hosting && ready && activeInstance?.isRunning && (
                    <p className="text-white/60">
                      {queued
                        ? tr("Закройте Minecraft обычным способом и оставьте эту вкладку открытой. Slate запустит игру на сервере.")
                        : tr("Minecraft уже открыт. Выберите мир Slate в сетевой игре или нажмите «Зайти на сервер» для входа после закрытия игры.")}
                    </p>
                  )}
                  <p className="font-mono-num text-white/60">
                    ↑ {formatBytes(status.uploadSpeed ?? 0)}{tr("/с · ↓")} {formatBytes(status.downloadSpeed ?? 0)}{tr("/с · всего")} {formatBytes(status.bytesSent + status.bytesReceived)}
                  </p>
                </section>
                <section className={card}>
                  <strong>
                    {tr("Игроки")} {players.filter((p) => !p.pending).length} {tr("из")} {status.maxPlayers}
                    {waiting && hosting ? tr(" · есть запросы на вход") : ""}
                  </strong>
                  {players.map((p) => (
                    <div key={p.id} className="flex items-center gap-3 flex-wrap">
                      <span className="size-8 rounded-lg bg-[#4cc38a]/15 text-[#4cc38a] grid place-items-center font-medium">
                        {p.name.slice(0, 1).toUpperCase()}
                      </span>
                      <div className="mr-auto">
                        <b>{p.name}</b>{" "}
                        <span className="text-white/50">
                          {p.host ? tr("хозяин") : p.pending ? tr("ждёт подтверждения") : tr("гость")}
                          {p.id === status.selfId ? tr(" · вы") : ""}
                        </span>
                        <div className="text-[12px] text-white/50">
                          {minutes(p.joinedAt, tr)}
                          {!p.host && " · " + (quality(p, tr) || tr("Измеряем пинг…"))}
                        </div>
                      </div>
                      {hosting && p.pending && (
                        <button className={primary} onClick={() => player(p.id, true)}>
                          {tr("Впустить")}
                        </button>
                      )}
                      {hosting && !p.host && (
                        <button className={btn} onClick={() => player(p.id, false)}>
                          {p.pending ? tr("Отклонить") : tr("Отключить игрока")}
                        </button>
                      )}
                    </div>
                  ))}
                  <History lang={lang} roomKey={status.roomKey} online={players} />
                </section>
                {network && network.key === status.roomKey && !me?.pending &&
                  <NetworkPanel key={network.key} network={network} activeNames={players.map(p=>p.name)}/>}
                {roomDiff && roomDiff.changes.length > 0 && status.pack && (
                  <section className={card + " border-amber-400/40"}>
                    <strong>{tr("Ваша сборка отличается от сборки хозяина")}</strong>
                    <ul className="max-h-40 overflow-auto text-white/70">
                      {roomDiff.changes.map(describe).map((c) => (
                        <li key={c}>{c}</li>
                      ))}
                    </ul>
                    {roomDiff.compatible && (
                      <p className="text-white/60">
                        {tr("Лишние моды будут удалены с возможностью отката. Миры и настройки сохранятся. Обновляйте только от знакомых.")}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      {syncButton(roomDiff, status.pack)}
                      <button
                        className={btn}
                        disabled={busy || !activeInstance}
                        onClick={() =>
                          run(async () =>
                            imported(await exchange<Instance>(activeInstance!.id, "import", status.pack!)),
                          )
                        }
                      >
                        {tr("Установить отдельно")}
                      </button>
                    </div>
                  </section>
                )}
              </>
            )}
            {!active && network && <section className="space-y-2">
              <div className="flex items-center gap-2">
                <strong className="mr-auto">{savedInvites.find(i=>i.key===network.key)?.name ?? rooms.find(r=>r.key===network.key)?.name} · {tr("В сети")}</strong>
                <button className={btn} onClick={()=>selectNetwork(null)}>{tr("Перейти офлайн")}</button>
              </div>
              <p className="text-white/60">{tr("Мир пока не подключён")}</p>
              <NetworkPanel network={network} activeNames={[]}/>
            </section>}
            {otherRooms.length > 0 && (
              <section className={card}>
                <strong>{tr("Не в сети")}</strong>
                {active && (
                  <p className="text-white/60">
                    {tr("Чтобы сменить сеть,")}{" "}
                    {tr("выйдите из текущей")}.
                  </p>
                )}
                <div className="divide-y divide-white/5">
                  {otherRooms.map((r) => {
                    const instance = instances.find((i) => i.id === r.instanceId);
                    return (
                      <div key={r.id} className="py-2 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <div className="mr-auto min-w-0">
                            <div className="font-medium break-words">{r.name}</div>
                            <div className="text-xs text-white/55">
                              {instance && instance.name !== r.name && instance.name + " · "}
                              {tr("Мест")} {r.places} {r.port && <>{tr("· порт")} {r.port}</>}
                              {r.approval && tr(" · вход по запросу")}
                            </div>
                          </div>
                          {!active && (
                            <button
                              className={btn}
                              disabled={busy}
                              onClick={() => {
                                if (r.instanceId && !instance) configure(r);
                                else void saveRoom({...r,port:detectedLanPort ?? undefined}, true);
                              }}
                            >
                              {tr("Войти в сеть")}
                            </button>
                          )}
                          <button className={btn} disabled={busy} onClick={() => configure(r)}>
                            {tr("Настроить")}
                          </button>
                          {roomMenu(r)}
                        </div>
                        <History lang={lang} roomKey={r.key} />
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
            {savedInvites.some(i=>!network || i.key!==network.key) && (
              <section className={card}>
                <strong>{tr("Сети друзей")}</strong>
                {savedInvites.filter(i=>!network || i.key!==network.key).map((i) => (
                  <div key={i.code} className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="mr-auto break-all">{i.name}</span>
                      <button
                        className={btn}
                        disabled={busy || active}
                        title={active ? tr("Сначала завершите текущее подключение") : undefined}
                        onClick={() => { if (i.key) selectNetwork(i.key); else join(i.code, true); }}
                      >
                        {tr("Войти в сеть")}
                      </button>
                    </div>
                    {i.code === code && compatibility}
                    <History lang={lang} roomKey={i.key} />
                  </div>
                ))}
              </section>
            )}
            {!active && !otherRooms.length && !savedInvites.length && (
              <section className={card + " text-center py-10"}>
                <Users className="mx-auto text-white/50" size={24} />
                <strong className="block font-medium">{tr("Здесь пока нет комнат")}</strong>
                <p className="text-white/60">
                  {tr("Создайте комнату или подключитесь по коду друга на вкладке «Играть».")}
                </p>
              </section>
            )}
          </>
        )}
        {editing && (
          <SlateDialog
            title={tr("Комната «") + editing.name + "»"}
            close={() => {
              if (!busy) edit(undefined);
            }}
          >
            {!active && detectedLanPort && detectedLanPort !== editing.port && (
              <p className="text-white/60">
                {tr("Подставлен новый порт локальной игры. Проверьте его перед открытием доступа.")}
              </p>
            )}
            <RoomForm {...formProps} initial={editing} />
            {formError && (
              <p role="alert" className="text-amber-200">
                {formError}
              </p>
            )}
          </SlateDialog>
        )}

        {tab === "friends" && <Friends hosting={hosting} canJoin={!active && !busy} join={join} />}

        {tab === "packs" &&
          (activeInstance ? (
            <section className={card}>
              <strong>{activeInstance.name}</strong>
              <p className="text-white/60">
                {tr("Код сборки содержит версию, загрузчик и моды с Modrinth. Для остальных модов используйте экспорт .mrpack. Устанавливайте сборки только от знакомых.")}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  className={btn}
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      await navigator.clipboard.writeText(await exchange<string>(activeInstance.id, "copy"));
                      tell(tr("Код сборки скопирован"));
                    })
                  }
                >
                  {tr("Скопировать код сборки")}
                </button>
                <button
                  disabled={busy}
                  className={btn}
                  onClick={() =>
                    run(async () => {
                      const token = await invoke<string>("social", {
                        action: "share",
                        code: await exchange<string>(activeInstance.id, "copy"),
                      });
                      await navigator.clipboard.writeText(token);
                      tell(
                        tr("Код ") +
                          token +
                          tr(" скопирован · для друзей, пока вы в сети, до 30 минут. Новый код заменяет прежний."),
                      );
                    })
                  }
                >
                  {tr("Короткий код для друзей")}
                </button>
              </div>
              <textarea
                className={field + " h-20"}
                disabled={busy}
                placeholder={tr("Код сборки SLATE-PACK-…")}
                value={packCode}
                onChange={(e) => {
                  setPackCode(e.target.value);
                  setMatch(null);
                }}
              />
              <div className="flex gap-2 flex-wrap">
                {match && syncButton(match, packCode.trim())}
                <button
                  className={btn}
                  disabled={busy || !packCode.trim()}
                  onClick={() =>
                    run(async () => {
                      const full =
                        packCode.trim().length === 10
                          ? await invoke<string>("social", { action: "resolve", code: packCode.trim() })
                          : packCode.trim();
                      setPackCode(full);
                      setMatch(await exchange<Match>(activeInstance.id, "compare", full));
                    })
                  }
                >
                  {tr("Сравнить")}
                </button>
                {match && (
                  <button
                    className={primary}
                    disabled={busy}
                    onClick={() =>
                      run(async () =>
                        imported(await exchange<Instance>(activeInstance.id, "import", packCode.trim())),
                      )
                    }
                  >
                    {tr("Создать сборку «")}{match.name}» ({match.count})
                  </button>
                )}
              </div>
              {match && match.compatible && match.changes.length > 0 && (
                <p className="text-white/60">
                  {tr("Лишние моды будут удалены с возможностью отката. Настройки и миры сохранятся.")}
                </p>
              )}
              {match && (
                <ul className="text-white/70">
                  {match.changes.length ? (
                    match.changes.map(describe).map((c) => <li key={c}>{c}</li>)
                  ) : (
                    <li>{tr("Различий нет")}</li>
                  )}
                </ul>
              )}
            </section>
          ) : (
            <p className="text-white/60">{tr("Сначала создайте сборку.")}</p>
          ))}

        {tab === "help" && (
          <section className={card}>
            <ol className="list-decimal pl-5 space-y-2 text-white/70">
              {guide.slice(0, 6).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ol>
            <p className="text-white/60">{guide[6]}</p>
          </section>
        )}
      </div>
    </div>
    </div>
    </Language.Provider>
  );
};
