import React, { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { api } from "../api";
import type { CoopPlayer, CoopStatus, Instance, LanguageCode } from "../types";
import type { LocaleStrings } from "../i18n";
import { SlateCheckbox, SlateNumberStepper, SlateSegmented } from "./SlateUI";
import { formatBytes } from "../utils/format";
import { btn, card, field, Friends, primary } from "./Friends";
import { guides } from "./coopGuides";
import { askConfirm } from "./Dialog";
import {
  clearRoom,
  connections,
  currentGuest,
  displayName,
  hosted,
  invitations,
  readList,
  type HostedRoom,
} from "../rooms";

interface Props {
  lang: LanguageCode;
  t: LocaleStrings;
  status: CoopStatus;
  detectedLanPort: number | null;
  activeInstance: Instance | null;
  playerName: string;
  preparing: boolean;
  refreshed: () => Promise<void>;
  launch: (i: Instance, address: string) => void;
  imported: (i: Instance) => void;
  onStatusChanged: (st: CoopStatus) => void;
}
interface Match {
  name: string;
  count: number;
  changes: string[];
  compatible: boolean;
  revision: string;
}
type Tab = "room" | "friends" | "packs" | "help";

const exchange = <T,>(instanceId: string, action: string, code?: string, expected?: string) =>
  invoke<T>("exchange", { instanceId, action, code, expected, required: readList("required:" + instanceId) });
const minutes = (from: number) => {
  const m = Math.max(0, Math.floor((Date.now() / 1000 - from) / 60));
  return m < 1 ? "только что" : m < 60 ? `${m} мин` : `${Math.floor(m / 60)} ч ${m % 60} мин`;
};
const quality = (p: CoopPlayer) =>
  p.ping === null
    ? ""
    : `${p.ping} мс · ${p.ping < 80 ? "отлично" : p.ping < 160 ? "нормально" : "высокая задержка"} · ${p.direct ? "напрямую" : "через ретранслятор"}`;

function History({ roomKey, online = [] }: { roomKey?: string | null; online?: CoopPlayer[] }) {
  const past = connections(roomKey ?? undefined).filter(
    (p) => !online.some((o) => o.id === p.id && o.joinedAt === p.joinedAt),
  );
  if (!past.length) return null;
  return (
    <details className="text-[12px] text-white/60">
      <summary className="cursor-pointer hover:text-white">История подключений · {past.length}</summary>
      <div className="max-h-44 overflow-y-auto mt-2">
        {past.map((p) => (
          <div key={p.joinedAt + ":" + p.id} className="py-1 break-words">
            <b className="text-white/85">{p.name}</b> · {new Date(p.joinedAt * 1000).toLocaleString("ru-RU")}
            {p.host ? " · хозяин" : p.pending ? " · запрос" : quality(p) && " · " + quality(p)}
          </div>
        ))}
      </div>
    </details>
  );
}

export const CoopView: React.FC<Props> = ({
  t,
  lang,
  status,
  detectedLanPort,
  activeInstance,
  playerName,
  launch,
  imported,
  onStatusChanged,
  preparing,
  refreshed,
}) => {
  const [tab, setTab] = useState<Tab>("room");
  const [rooms, saveRooms] = useState(hosted);
  useEffect(() => {
    saveRooms(hosted());
  }, [status.mode]);
  const [selected, select] = useState<string>();
  const [alias, setAlias] = useState(() => displayName(playerName));
  const name = alias.trim() || playerName;
  const [preview, review] = useState<{
    code: string;
    pack?: string;
    warning: string;
    diff?: Match;
    instanceId?: string;
  }>();
  const [port, setPort] = useState(detectedLanPort ?? 25565);
  const [roomName, setRoomName] = useState(activeInstance?.name ?? "Slate World");
  const [places, setPlaces] = useState(8);
  const [approval, setApproval] = useState(false);
  const [code, setCode] = useState("");
  const savedInvites = invitations().filter((i) => !status.deletedRoom || status.deletedRoom !== i.key);
  const [packCode, setPackCode] = useState("");
  const [match, setMatch] = useState<Match | null>(null);
  const [roomDiff, setRoomDiff] = useState<Match | null>(null);
  const [revision, rescan] = useState(0);
  const [queued, queue] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [message, tell] = useState("");

  useEffect(() => {
    if (detectedLanPort) setPort(detectedLanPort);
  }, [detectedLanPort]);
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
      setTab("room");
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
        if (current) tell(String(e));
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
      tell(String(e));
    } finally {
      setBusy(false);
    }
  };
  const copy = (text: string, done: string) =>
    run(async () => {
      await navigator.clipboard.writeText(text);
      tell(done);
    });
  const host = () =>
    run(async () => {
      // Without a pack code the room still works, guests just get no comparison.
      const pack = activeInstance
        ? await exchange<string>(activeInstance.id, "copy").catch(() => null)
        : null;
      const id = selected ?? crypto.randomUUID();
      const st = await api.coopStartHost(port, roomName, name, places, approval, pack, id);
      const room = {
        name: st.roomName,
        key: st.roomKey ?? undefined,
        id,
        places,
        approval,
        port,
        instanceId: activeInstance?.id,
      };
      const next = [room, ...rooms.filter((r) => r.id !== id)];
      localStorage.setItem("slate.rooms", JSON.stringify(next));
      saveRooms(next);
      select(id);
      onStatusChanged(st);
      if (activeInstance && !pack) tell("Комната открыта. Список модов пока недоступен.");
    });
  function choose(room?: HostedRoom) {
    select(room?.id);
    setRoomName(room?.name ?? activeInstance?.name ?? "Slate World");
    setPlaces(room?.places ?? 8);
    setApproval(room?.approval ?? false);
    setPort(detectedLanPort ?? room?.port ?? 25565);
  }
  const remove = (room: HostedRoom) =>
    run(async () => {
      if (
        !(await askConfirm(
          "Удалить комнату «" +
            room.name +
            "»? Участники отключатся, старое приглашение перестанет работать.",
          "Удалить",
          true,
        ))
      )
        return;
      await invoke("coop_delete_room", { roomId: room.id });
      const next = rooms.filter((r) => r.id !== room.id);
      localStorage.setItem("slate.rooms", JSON.stringify(next));
      if (room.key) clearRoom(room.key);
      saveRooms(next);
      if (selected === room.id) choose();
    });
  const connect = async (value: string) => {
    onStatusChanged(await api.coopJoinRoom(value.trim(), name));
    review(undefined);
  };
  const join = (value: string) => {
    setTab("room");
    setCode(value);
    review(undefined);
    void run(async () => {
      let pack: string | null = null;
      try {
        pack = await invoke<string | null>("room_preview", { code: value });
        if (!activeInstance || !pack) {
          review({ code: value, warning: "У комнаты или игрока нет данных о сборке." });
          return;
        }
        const diff = await exchange<Match>(activeInstance.id, "compare", pack);
        if (diff.changes.length) {
          review({
            code: value,
            pack,
            diff,
            instanceId: activeInstance.id,
            warning: diff.changes.join("\n"),
          });
          return;
        }
      } catch {
        review({ code: value, warning: "Проверка недоступна. Убедитесь, что версии игры и моды совпадают." });
        return;
      }
      await connect(value);
    });
  };
  const player = (id: number, accept: boolean) =>
    run(async () => {
      await invoke("coop_player", { id, accept });
    });

  const hosting = status.mode === "host";
  const active = hosting || status.mode === "guest";
  const players = status.players ?? [];
  const waiting = players.some((p) => p.pending);
  const me = currentGuest(status, name);
  const myRoom = rooms.find((r) => !!r.key && r.key === status.roomKey);
  const address = "127.0.0.1:" + status.localPort;
  const ready =
    status.mode === "guest" && !!status.localPort && !me?.pending && (status.selfId == null || !!me);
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
            if (tab === "packs") setMatch({ ...diff, changes: [] });
            rescan((n) => n + 1);
            tell("Моды синхронизированы. Настройки и миры сохранены.");
            if (invite) await connect(invite);
          })
        }
      >
        {activeInstance.isRunning
          ? "Для обновления закройте игру"
          : invite
            ? "Обновить и войти"
            : "Синхронизировать моды"}
      </button>
    );
  }
  const guide = guides[lang];

  return (
    <div className="h-full overflow-y-auto px-8 py-6 animate-page-enter">
      <div className="max-w-[900px] mx-auto space-y-4 pb-8 text-[13px] text-[#ededed]">
        <div>
          <h1 className="text-[28px] font-medium">{t.coop.title}</h1>
          <p className="text-[#a1a1a6]">{t.coop.subtitle}</p>
        </div>
        <SlateSegmented<Tab>
          value={tab}
          onChange={setTab}
          options={[
            {
              value: "room",
              label: active ? `Комната · ${players.filter((p) => !p.pending).length}` : "Играть",
            },
            { value: "friends", label: "Друзья" },
            { value: "packs", label: "Сборки" },
            { value: "help", label: "Помощь" },
          ]}
        />

        {tab === "room" && !active && (
          <>
            <div className="flex items-center flex-wrap gap-3">
              <label htmlFor="coop-name" className="text-white/70">
                Имя в комнате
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
              <span className="ml-auto text-white/60 truncate">{activeInstance?.name}</span>
            </div>
            {(rooms.length > 0 || savedInvites.length > 0) && (
              <section className={card}>
                <strong>Мои комнаты</strong>
                {rooms.map((r) => (
                  <div key={r.id}>
                    <div className="flex items-center flex-wrap gap-2">
                      <span className="mr-auto break-all">
                        {r.name} <span className="text-white/50"> · хозяин</span>
                      </span>
                      <button className={btn} disabled={busy} onClick={() => choose(r)}>
                        {selected === r.id ? "Выбрана" : "Выбрать"}
                      </button>
                      <button className={btn} disabled={busy} onClick={() => remove(r)}>
                        Удалить
                      </button>
                    </div>
                    <History roomKey={r.key} />
                  </div>
                ))}
                {savedInvites.map((i) => (
                  <div key={i.code}>
                    <div className="flex items-center gap-2">
                      <span className="mr-auto break-all">
                        {i.name} <span className="text-white/50"> · гость</span>
                      </span>
                      <button className={btn} disabled={busy} onClick={() => join(i.code)}>
                        Подключиться
                      </button>
                    </div>
                    <History roomKey={i.key} />
                  </div>
                ))}
              </section>
            )}
            <div className="grid gap-4 md:grid-cols-2">
              <section className={card}>
                <div className="flex items-center justify-between gap-2">
                  <strong>{selected ? "Открыть комнату" : t.coop.hostTitle}</strong>
                  {selected && (
                    <button className={btn} onClick={() => choose()}>
                      Новая комната
                    </button>
                  )}
                </div>
                <p className="text-white/60">
                  {detectedLanPort
                    ? "Обнаружен мир в локальной сети"
                    : "В игре нажмите Esc → Открыть для сети. Порт подставится сам."}
                </p>
                <div className="flex items-center justify-between gap-2">
                  <span>Порт Minecraft</span>
                  <SlateNumberStepper value={port} min={1} max={65535} step={1} onChange={setPort} />
                </div>
                <input
                  className={field}
                  aria-label="Название комнаты"
                  placeholder="Название комнаты"
                  value={roomName}
                  maxLength={48}
                  onChange={(e) => setRoomName(e.target.value)}
                />
                <div className="flex items-center gap-3">
                  <span className="mr-auto">Мест вместе с вами</span>
                  <SlateNumberStepper value={places} min={2} max={16} step={1} onChange={setPlaces} />
                </div>
                <SlateCheckbox checked={approval} onChange={setApproval} label="Подтверждать вход игроков" />
                <button className={primary + " w-full"} disabled={busy} onClick={host}>
                  Открыть доступ друзьям
                </button>
              </section>
              <section className={card}>
                <strong>{t.coop.joinTitle}</strong>
                {preview && preview.code === code && (
                  <div className="space-y-2">
                    <strong>Проверка совместимости</strong>
                    <p className="max-h-40 overflow-auto whitespace-pre-line text-orange-200">
                      {preview.warning}
                    </p>
                    {preview.diff?.compatible && (
                      <p className="text-white/60">
                        В «{activeInstance?.name}» лишние моды будут удалены с возможностью отката. Миры и
                        настройки сохранятся. Обновляйте только от знакомых.
                      </p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      {preview.pack &&
                        preview.diff &&
                        preview.instanceId === activeInstance?.id &&
                        syncButton(preview.diff, preview.pack, code)}
                      <button disabled={busy} className={btn} onClick={() => run(() => connect(code))}>
                        Войти всё равно
                      </button>
                      {preview.pack && activeInstance && (
                        <button
                          disabled={busy}
                          className={btn}
                          onClick={() => {
                            setPackCode(preview.pack!);
                            setMatch(preview.diff ?? null);
                            setTab("packs");
                          }}
                        >
                          Установить отдельно
                        </button>
                      )}
                    </div>
                  </div>
                )}
                <p className="text-white/60">
                  Вставьте код приглашения или зайдите к другу из раздела «Друзья».
                </p>
                <textarea
                  className={field + " h-28"}
                  placeholder="SLATE-…"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
                <button
                  className={primary + " w-full"}
                  disabled={busy || !code.trim()}
                  onClick={() => join(code.trim().split(/\s+/)[0])}
                >
                  {busy ? "Подключаемся…" : "Подключиться"}
                </button>
              </section>
            </div>
          </>
        )}

        {tab === "room" && active && (
          <>
            <section className={card}>
              <div className="flex items-center gap-3 flex-wrap">
                <div className="mr-auto">
                  <h2 className="text-[20px] font-medium">{status.roomName}</h2>
                  <span className="text-[#4cc38a]">{hosting ? t.coop.activeHost : t.coop.activeGuest}</span>
                </div>
                {hosting && status.inviteCode && (
                  <button
                    className={primary}
                    onClick={() => copy(status.inviteCode!, "Приглашение скопировано")}
                  >
                    Скопировать приглашение
                  </button>
                )}
                {!hosting && (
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
                    {queued ? "Отменить вход" : preparing ? "Запуск…" : "Зайти на сервер"}
                  </button>
                )}
                <button
                  className={btn}
                  disabled={busy}
                  onClick={() => run(async () => onStatusChanged(await api.coopStop()))}
                >
                  {hosting ? "Закрыть доступ" : "Выйти"}
                </button>
                {hosting && myRoom && (
                  <button className={btn} disabled={busy} onClick={() => remove(myRoom)}>
                    Удалить комнату
                  </button>
                )}
              </div>
              {!hosting && (
                <div className="flex items-center flex-wrap gap-2 text-white/70">
                  {me?.pending ? (
                    "Ждём, пока хозяин разрешит вход…"
                  ) : (
                    <>
                      <b className="font-mono-num text-[#4cc38a]">{address}</b>
                      <button
                        className={btn}
                        disabled={busy}
                        onClick={() => copy(address, "Адрес скопирован")}
                      >
                        Скопировать IP
                      </button>
                      <span className="ml-auto">{activeInstance?.name ?? "Сначала создайте сборку"}</span>
                    </>
                  )}
                </div>
              )}
              {!hosting && activeInstance?.isRunning && (
                <p className="text-white/60">
                  {queued
                    ? "Закройте Minecraft обычным способом и оставьте эту вкладку открытой. Slate запустит игру на сервере."
                    : "Minecraft уже открыт. Выберите мир Slate в сетевой игре или нажмите «Зайти на сервер» для входа после закрытия игры."}
                </p>
              )}
              <p className="font-mono-num text-white/60">
                ↑ {formatBytes(status.uploadSpeed ?? 0)}/с · ↓ {formatBytes(status.downloadSpeed ?? 0)}/с ·
                всего {formatBytes(status.bytesSent + status.bytesReceived)}
              </p>
            </section>
            <section className={card}>
              <strong>
                Игроки {players.filter((p) => !p.pending).length} из {status.maxPlayers}
                {waiting && hosting ? " · есть запросы на вход" : ""}
              </strong>
              {players.map((p) => (
                <div key={p.id} className="flex items-center gap-3 flex-wrap">
                  <span className="size-8 rounded-lg bg-[#4cc38a]/15 text-[#4cc38a] grid place-items-center font-medium">
                    {p.name.slice(0, 1).toUpperCase()}
                  </span>
                  <div className="mr-auto">
                    <b>{p.name}</b>{" "}
                    <span className="text-white/50">
                      {p.host ? "хозяин" : p.pending ? "ждёт подтверждения" : "гость"}
                      {p.id === status.selfId ? " · вы" : ""}
                    </span>
                    <div className="text-[12px] text-white/50">
                      {minutes(p.joinedAt)}
                      {quality(p) && " · " + quality(p)}
                    </div>
                  </div>
                  {hosting && p.pending && (
                    <button className={primary} onClick={() => player(p.id, true)}>
                      Впустить
                    </button>
                  )}
                  {hosting && !p.host && (
                    <button className={btn} onClick={() => player(p.id, false)}>
                      {p.pending ? "Отклонить" : "Отключить"}
                    </button>
                  )}
                </div>
              ))}
              <History roomKey={status.roomKey} online={players} />
            </section>
            {roomDiff && roomDiff.changes.length > 0 && status.pack && (
              <section className={card + " border-amber-400/40"}>
                <strong>Ваша сборка отличается от сборки хозяина</strong>
                <ul className="max-h-40 overflow-auto text-white/70">
                  {roomDiff.changes.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
                {roomDiff.compatible && (
                  <p className="text-white/60">
                    Лишние моды будут удалены с возможностью отката. Миры и настройки сохранятся. Обновляйте
                    только от знакомых.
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
                    Установить отдельно
                  </button>
                </div>
              </section>
            )}
          </>
        )}

        {tab === "friends" && <Friends hosting={hosting} canJoin={!active && !busy} join={join} />}

        {tab === "packs" &&
          (activeInstance ? (
            <section className={card}>
              <strong>{activeInstance.name}</strong>
              <p className="text-white/60">
                Код сборки содержит версию, загрузчик и моды с Modrinth. Для остальных модов используйте
                экспорт .mrpack. Устанавливайте сборки только от знакомых.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  className={btn}
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      await navigator.clipboard.writeText(await exchange<string>(activeInstance.id, "copy"));
                      tell("Код сборки скопирован");
                    })
                  }
                >
                  Скопировать код сборки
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
                        "Код " +
                          token +
                          " скопирован · для друзей, пока вы в сети, до 30 минут. Новый код заменяет прежний.",
                      );
                    })
                  }
                >
                  Короткий код для друзей
                </button>
              </div>
              <textarea
                className={field + " h-20"}
                disabled={busy}
                placeholder="Код сборки SLATE-PACK-…"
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
                  Сравнить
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
                    Создать сборку «{match.name}» ({match.count})
                  </button>
                )}
              </div>
              {match && match.compatible && match.changes.length > 0 && (
                <p className="text-white/60">
                  Лишние моды будут удалены с возможностью отката. Настройки и миры сохранятся.
                </p>
              )}
              {match && (
                <ul className="text-white/70">
                  {match.changes.length ? (
                    match.changes.map((c) => <li key={c}>{c}</li>)
                  ) : (
                    <li>Различий нет</li>
                  )}
                </ul>
              )}
            </section>
          ) : (
            <p className="text-white/60">Сначала создайте сборку.</p>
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

        {message && (
          <p role="status" className="text-white/80 break-all">
            {message}
          </p>
        )}
      </div>
    </div>
  );
};
