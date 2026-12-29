import { test, expect } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GameOptions } from "../src/components/GameOptions";
import { CoopView } from "../src/components/CoopView";
import { LOCALES } from "../src/i18n";
import {
  currentGuest,
  mergeConnections,
  invitations,
  rememberGuest,
  clearRoom,
  hosted,
  nextRoomName,
  roomPort,
  saveHostedRoom,
} from "../src/rooms";
import { gameSettings, keyboard, settings, spec } from "../src/gameOptions";
import { Language, messages, translators } from "../src/translate";
import type { CoopStatus, Instance, CoopPlayer } from "../src/types";

const player: CoopPlayer = {
  id: 2,
  name: "Guest",
  pending: true,
  host: false,
  joinedAt: 1,
  ping: 52,
  direct: true,
};
const status = {
  mode: "guest",
  roomKey: "room",
  selfId: 2,
  inviteCode: "code",
  roomName: "Test",
  localPort: 59876,
  players: [{ ...player, id: 1, pending: false, host: true }, player],
  bytesSent: 0,
  bytesReceived: 0,
} as CoopStatus;
function storage() {
  const data = new Map<string, string>();
  Object.assign(globalThis, {
    localStorage: {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => data.set(k, v),
      removeItem: (k: string) => data.delete(k),
    },
  });
}
test("Guest identity survives matching names, saved rooms follow the endpoint and delete only on request", () => {
  storage();
  expect(currentGuest(status, "Guest")?.pending).toBe(true);
  rememberGuest(status);
  rememberGuest({ ...status, inviteCode: "fresh" });
  rememberGuest({ ...status, roomKey: "another", inviteCode: "other" });
  expect(invitations().map((i) => i.code)).toEqual(["other", "fresh"]);
  clearRoom("room");
  expect(invitations().map((i) => i.code)).toEqual(["other"]);
  const updated = mergeConnections([player], [{ ...player, pending: false }]);
  expect(updated.length).toBe(1);
  expect(updated[0].pending).toBe(false);
  expect(mergeConnections(updated, [{ ...player, joinedAt: 20 }]).length).toBe(2);
});
test("Rooms keep distinct identities and opening one does not overwrite the others", () => {
  storage();
  const first = { id: "one", key: "stable", name: "Мир", places: 8, approval: true, manualPort: 12345 };
  saveHostedRoom(first);
  const second = { id: "two", name: nextRoomName(hosted(), "Мир"), places: 4, approval: false };
  expect(second.name).toBe("Мир 2");
  saveHostedRoom(second);
  expect(nextRoomName(hosted(), "мир")).toBe("мир 3");
  expect(hosted()).toEqual([second, first]);
  saveHostedRoom({ ...second, name: "Лето", key: "another" });
  expect(hosted()).toHaveLength(2);
  expect(hosted()[1]).toEqual(first);
});
test("The active room and closed rooms are together, separate from the creation form", () => {
  storage();
  const props = {
    t: LOCALES.ru,
    lang: "ru" as const,
    playerName: "Host",
    lanPorts: {},
    activeInstance: null,
    preparing: false,
    refreshed: async () => {},
    onStatusChanged: () => {},
    imported: () => {},
    launch: () => {},
  };
  const idle = { ...status, mode: "idle", roomKey: null, inviteCode: null, players: [] };
  const start = renderToStaticMarkup(<CoopView {...props} status={idle} />);
  expect(start).toContain("Играть");
  expect(start).toContain("Сети");
  expect(start).toContain("Создать сеть");
  expect(start).toContain("Порт Minecraft (необязательно)");
  expect(start).not.toContain("Только создать");
  expect(start).not.toContain('type="checkbox"');
  expect(start).not.toContain("Закрытые комнаты");
  saveHostedRoom({ id: "one", name: "Test", key: "room", places: 8, approval: false });
  saveHostedRoom({ id: "two", name: "Вторая", places: 6, approval: true });
  const html = renderToStaticMarkup(
    <CoopView {...props} status={{ ...status, mode: "host", targetPort: 25565 }} />,
  );
  expect(html).toContain("Создать сеть");
  expect(html).toContain("Перейти офлайн");
  expect(html).toContain("Порт Minecraft");
  expect(html).toContain("Вторая");
  expect(html).toContain("Настроить");
  expect(html).not.toContain("Название комнаты");
  expect(html).not.toContain("Удалить комнату");
  expect(html).not.toContain("Войти в сеть");
  const afterStop = renderToStaticMarkup(<CoopView {...props} status={idle} />);
  expect(afterStop.match(/Войти в сеть/g)).toHaveLength(2);
  expect(afterStop).not.toContain("Перейти офлайн");
});
test("Members can use chat without a Minecraft world and the host sees the port", () => {
  storage();
  const props = {
    lang: "ru" as const, t: LOCALES.ru, playerName: "Host", activeInstance: null,
    lanPorts: { i: 49321 }, preparing: false, refreshed: async () => {},
    onStatusChanged: () => {}, imported: () => {}, launch: () => {},
    network: {key:"room", messages:[], members:[{name:"OfflineMember",id:"m",online:false}]},
  };
  const host = renderToStaticMarkup(<CoopView {...props} status={{...status,mode:"host",selfId:1,roomKey:"room",targetPort:25565}}/>);
  expect(host).toContain("Порт Minecraft");
  expect(host).toContain("Чат сети");
  expect(host).toContain("OfflineMember");
  const guest = renderToStaticMarkup(<CoopView {...props} status={{...status,mode:"guest",roomKey:"room",targetPort:0}}/>);
  expect(guest).toContain("Мир пока не подключён");
  expect(guest).not.toContain("Зайти на сервер");
  const idle = renderToStaticMarkup(<CoopView {...props} status={{...status,mode:"idle",roomKey:null,players:[]}}/>);
  expect(idle).toContain("Чат сети");
  expect(idle).toContain("Перейти офлайн");
});

test("A guest sees their network, the address and a gated direct join action", () => {
  storage();
  const html = renderToStaticMarkup(
    <CoopView
      t={LOCALES.ru}
      lang="ru"
      playerName="Guest"
      lanPorts={{}}
      status={status}
      activeInstance={{ id: "i", name: "Test" } as Instance}
      preparing={false}
      refreshed={async () => {}}
      onStatusChanged={() => {}}
      imported={() => {}}
      launch={() => {}}
    />,
  );
  expect(html).toContain("52 мс");
  expect(html).toContain("напрямую");
  expect(html).toMatch(/disabled=""[^>]*>Зайти на сервер/);
  expect(html).not.toContain("Удалить комнату");
});
test("Game settings expose both scopes and classify extra game bindings", () => {
  const html = renderToStaticMarkup(<GameOptions instances={[]} />);
  expect(html).toContain("Все текущие сборки");
  expect(html).toContain("Новые и импортированные");
  expect(html).toContain("Дальность прорисовки");
  expect(Object.keys(settings).length).toBeGreaterThan(100);
  expect(spec("key_mod.zoom").group).toBe(1);
  expect(keyboard("KeyW")).toBe("key.keyboard.w");
  expect(keyboard("ShiftLeft")).toBe("key.keyboard.left.shift");
  expect(keyboard("Digit5")).toBe("key.keyboard.5");
});

test("room forms and Minecraft settings follow the selected language without changing stored values", () => {
  storage();
  for (const [lang, room, distance] of [
    ["ru", "Название комнаты", "Дальность прорисовки"],
    ["uk", "Назва кімнати", "Дальність промальовування"],
    ["de", "Raumname", "Sichtweite"],
    ["en", "Room name", "Render distance"],
  ] as const) {
    const form = renderToStaticMarkup(
      <CoopView lang={lang} t={LOCALES[lang]} playerName="Host" lanPorts={{}}
        activeInstance={null} preparing={false} refreshed={async () => {}}
        status={{ ...status, mode: "idle", roomKey: null, inviteCode: null, players: [] }}
        onStatusChanged={() => {}} imported={() => {}} launch={() => {}} />,
    );
    const options = renderToStaticMarkup(
      <Language.Provider value={lang}><GameOptions instances={[]} /></Language.Provider>,
    );
    expect(form).toContain(room);
    expect(options).toContain(distance);
    if (lang === "en" || lang === "de") expect(form + options).not.toMatch(/[а-яё]/i);
    const localized = gameSettings(translators[lang]).settings;
    expect(Object.keys(localized)).toEqual(Object.keys(settings));
    for (const [id, setting] of Object.entries(localized)) {
      expect(setting.initial).toEqual(settings[id].initial);
      expect(Object.keys(setting.choices ?? {})).toEqual(Object.keys(settings[id].choices ?? {}));
    }
  }
});

test("translations keep every placeholder and interpolate user data only once", () => {
  const slots = (text: string) => text.match(/\{\d+\}/g)?.sort() ?? [];
  for (const [source, translations] of Object.entries(messages)) {
    for (const value of translations) {
      expect(value.trim()).not.toBe("");
      expect(slots(value)).toEqual(slots(source));
    }
  }
  expect(translators.en("Только в «{0}»", "Test {0}")).toBe("Only in “Test {0}”");
});

test("A network takes the port of its own instance, and a manual port wins", () => {
  const room = { id: "r", name: "R", places: 8, approval: false, instanceId: "a" };
  expect(roomPort(room, { a: 50000, b: 50001 })).toBe(50000);
  expect(roomPort(room, { b: 50001 })).toBe(0);
  expect(roomPort({ ...room, manualPort: 25565 }, { a: 50000 })).toBe(25565);
  // Ports saved by older versions are stale and must not block detection.
  expect(roomPort({ ...room, port: 1234 } as typeof room, {})).toBe(0);
});
