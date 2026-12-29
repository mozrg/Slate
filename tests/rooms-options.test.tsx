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
const view = {
  lang: "ru" as const, t: LOCALES.ru, playerName: "Host", lanPorts: {}, activeInstance: null,
  preparing: false, refreshed: async () => {}, onStatusChanged: () => {}, imported: () => {}, launch: () => {},
  online: true, setOnline: () => {},
};
test("Every saved network is listed under one online switch, without join buttons", () => {
  storage();
  const start = renderToStaticMarkup(<CoopView {...view} statuses={{}} />);
  expect(start).toContain('role="switch"');
  expect(start).toContain("Дополнительно");
  expect(start).toContain("Порт Minecraft (необязательно)");
  expect(start).not.toContain("Только создать");
  saveHostedRoom({ id: "one", name: "Test", key: "room", places: 8, approval: false });
  saveHostedRoom({ id: "two", name: "Вторая", key: "second", places: 6, approval: true });
  const html = renderToStaticMarkup(
    <CoopView {...view} statuses={{ room: { ...status, mode: "host", targetPort: 25565 } }} />,
  );
  expect(html).toContain("Test");
  expect(html).toContain("Вторая");
  expect(html).toContain("Порт Minecraft");
  expect(html).not.toContain("Войти в сеть");
  expect(html).not.toContain("Перейти офлайн");
});
test("A network without a connection keeps its chat", () => {
  storage();
  saveHostedRoom({ id: "one", name: "Test", key: "room", places: 8, approval: false });
  const network = { key: "room", messages: [], members: [{ name: "OfflineMember", id: "m", online: false }] };
  const html = renderToStaticMarkup(<CoopView {...view} online={false} statuses={{}} networks={{ room: network }} />);
  expect(html).toContain("Чат сети");
  expect(html).toContain("OfflineMember");
  expect(html).toContain("Включите «В сети»");
});

test("A guest sees their network, the address and a gated direct join action", () => {
  storage();
  const html = renderToStaticMarkup(
    <CoopView {...view} playerName="Guest" statuses={{ room: status }} activeInstance={{ id: "i", name: "Test" } as Instance} />,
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
      <CoopView lang={lang} t={LOCALES[lang]} playerName="Host" lanPorts={{}} online setOnline={() => {}}
        activeInstance={null} preparing={false} refreshed={async () => {}}
        statuses={{}}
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

test("Host and guest network views keep sibling keys unique and render chat without clipping", () => {
  storage();
  saveHostedRoom({ id: "one", name: "Pack One", key: "room", places: 8, approval: false, instanceId: "inst-1" });
  const errors: string[] = [];
  const origError = console.error;
  console.error = (...args: unknown[]) => {
    errors.push(args.map(String).join(" "));
  };
  try {
    const inst = { id: "inst-1", name: "Pack One", mcVersion: "1.20.1" } as Instance;
    const net = {
      key: "room",
      members: [],
      messages: [{ id: 1, name: "", mine: true, text: "hello", time: 100, delivered: false }],
    };
    const hostHtml = renderToStaticMarkup(
      <CoopView
        {...view}
        activeInstance={inst}
        instances={[inst]}
        statuses={{ room: { ...status, mode: "host", selfId: 1, targetPort: 0 } }}
        networks={{ room: net }}
      />,
    );
    expect(hostHtml.match(/Порт Minecraft/g)).toHaveLength(1);
    expect(hostHtml).toContain("Поделиться сборкой");
    expect(hostHtml).toContain("только у вас");
    expect(hostHtml).toContain("px-1.5 pb-1.5");
    expect(hostHtml).toContain("-mx-1.5");

    const transfer = { job: null, progress: null, start: async () => {}, stop: async () => {} };
    const guestHtml = renderToStaticMarkup(
      <CoopView
        {...view}
        playerName="Guest"
        activeInstance={inst}
        instances={[inst]}
        transfer={transfer}
        statuses={{
          room: {
            ...status,
            mode: "guest",
            players: [
              { ...player, id: 1, pending: false, host: true },
              { ...player, pending: false },
            ],
          },
        }}
        networks={{ room: { key: "room", members: [], messages: [] } }}
      />,
    );
    expect(guestHtml).toContain("Чат сети");
    expect(errors.filter((e) => /same key/i.test(e))).toEqual([]);
  } finally {
    console.error = origError;
  }
});
