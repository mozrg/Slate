import React from "react";
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { nearestSlot, reordered } from "../src/components/InstanceLibrary";
import { instanceTab, InstanceTools } from "../src/components/InstanceTools";
import { backupEntry } from "../src/components/Worlds";
import type { Instance } from "../src/types";

test("insert in either direction without changing the saved order until drop", () => {
  const original = ["a", "b", "c", "d"];
  expect(reordered(original, 0, 2)).toEqual(["b", "c", "a", "d"]);
  expect(reordered(original, 3, 1)).toEqual(["a", "d", "b", "c"]);
  expect(reordered(original, 3, 4)).toEqual(original);
  expect(original).toEqual(["a", "b", "c", "d"]);
});
test("drag targets use rows, including the empty end of a partial grid row", () => {
  const slots = [
    { x: 100, y: 100 },
    { x: 400, y: 100 },
    { x: 700, y: 100 },
    { x: 100, y: 340 },
  ];
  expect(nearestSlot(slots, 390, 118)).toBe(1);
  expect(nearestSlot(slots, 684, 318)).toBe(3);
  expect(
    nearestSlot(
      [
        { x: 80, y: 40 },
        { x: 80, y: 120 },
      ],
      160,
      89,
    ),
  ).toBe(1);
});
test("instance tabs keep content first and separate export from navigation", () => {
  const markup = renderToStaticMarkup(
    <InstanceTools
      tab="content"
      onTab={() => {}}
      instance={{ id: "test" } as Instance}
      disabled={false}
      launch={() => {}}
      changed={() => {}}
    >
      <div>Проверить обновления</div>
    </InstanceTools>,
  );
  expect(markup.match(/role="tab"/g)).toHaveLength(5);
  expect(markup.match(/aria-selected="true"/g)).toHaveLength(1);
  expect(markup).toContain('role="tabpanel"');
  expect(markup.indexOf("Моды и ресурсы")).toBeLessThan(markup.indexOf("Миры"));
  expect(markup).not.toContain("Экспорт");
  expect(markup).toContain("Проверить обновления");
  expect(markup).not.toContain("Обновления модов");
});
test("saved sections select their own panel and the retired export tab falls back to content", () => {
  expect(instanceTab("export")).toBe("content");
  for (const id of ["content", "backups", "servers", "gallery", "maintenance"]) {
    const tab = instanceTab(id);
    expect(tab).toBe(id);
    const html = renderToStaticMarkup(
      <InstanceTools tab={tab} onTab={() => {}} instance={{ id: "test" } as Instance}
        disabled={false} launch={() => {}} changed={() => {}}>
        <div>Installed files</div>
      </InstanceTools>,
    );
    const selected = html.match(/id="([^"]+)"[^>]*role="tab" aria-selected="true"/)?.[1];
    expect(selected?.endsWith(id)).toBe(true);
    expect(html).toContain(`aria-labelledby="${selected}"`);
    expect(html.includes("Installed files")).toBe(id === "content");
    if (id === "maintenance") {
      expect(html.match(/class="tool-group"/g)).toHaveLength(4);
      expect(html).not.toContain("Исправить зависимости модов");
      expect(html).not.toContain("Очистить кэш старше");
    }
    if (id === "backups") {
      expect(html).toContain('aria-expanded="false"');
      expect(html).toContain("Резервные копии");
      expect(html).not.toContain("Восстановить");
    }
  }
});

test("world history compares local saves with automatic UTC snapshots without changing restore keys", () => {
  const saved = backupEntry("20261228-123456.789", false);
  const auto = backupEntry("20261228123456789", true);
  expect(saved.date.getTime()).toBe(new Date(2026, 11, 28, 12, 34, 56, 789).getTime());
  expect(auto.date.toISOString()).toBe("2026-12-28T12:34:56.789Z");
  expect(auto.name).toBe("20261228123456789");
  expect(saved.name).toBe("20261228-123456.789");
});
