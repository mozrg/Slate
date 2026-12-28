import { test, expect } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ModList } from "../src/components/ModList";
import { cause, diagnosis, repair } from "../src/diagnostics";
import { rangeSelection } from "../src/components/WorkspaceUI";
import type { InstalledMod } from "../src/types";

test("Only a small window of 10000 rows is rendered", () => {
  const mock = { getItem: () => null, setItem: () => {} };
  Object.assign(globalThis, { localStorage: mock, sessionStorage: mock });
  const items = Array.from(
    { length: 10000 },
    (_, i) =>
      ({
        fileName: i + ".jar",
        enabled: true,
        name: "Mod " + i,
        version: "1",
        source: "local",
        sizeBytes: 2000,
      }) as InstalledMod,
  );
  const html = renderToStaticMarkup(
    <ModList id="test" items={items} changed={() => {}} replace={() => {}} />,
  );
  expect(html.match(/role="option"/g)?.length).toBe(14);
  expect(html).toContain("Mod 0");
  expect(html).not.toContain("Mod 9999");
  expect(html).toContain("Поиск модов");
  expect(html).toContain("Действия с модами");
  expect(html).toContain("Выбрать · Mod 0");
  expect(html).not.toContain("Выбрать все");
  expect(html).not.toContain("Проверить обновления");
  expect(html).not.toContain('aria-label="Удалить"');
});
test("Ctrl toggles individual mods, Shift ranges work in either direction", () => {
  const keys = ["a", "b", "c", "d"];
  const selected = new Set(["a"]);
  expect([...rangeSelection(keys, selected, "a", 2, true, false)]).toEqual(["a", "c"]);
  expect([...rangeSelection(keys, selected, "a", 0, true, false)]).toEqual([]);
  expect([...rangeSelection(keys, selected, "d", 1, false, true)]).toEqual(["b", "c", "d"]);
  expect([...rangeSelection(keys, selected, "b", 3, true, true)]).toEqual(keys);
  expect([...rangeSelection(keys, selected, "hidden", 2, false, true)]).toEqual(["c"]);
});
test("Crash reports identify root cause and limit repairs", () => {
  expect(cause("Caused by: outer\nCaused by: failure token=example")).not.toContain("example");
  expect(cause("Caused by: outer\nCaused by: inner")).toContain("inner");
  expect(repair("OutOfMemoryError: Java heap space")).toBe("heap");
  expect(repair("native memory allocation failed")).toBeNull();
  expect(repair("Mod X requires fabric-api, which is missing")).toBe("dependencies");
  expect(diagnosis("class file version 65.0 recognizes class file versions up to 61.0")).toContain("Java 21");
});
