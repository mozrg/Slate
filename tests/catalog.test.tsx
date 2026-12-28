import React from "react";
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CatalogProject } from "../src/components/CatalogProject";
import { ViewSwitch } from "../src/components/SlateUI";
import { LOCALES } from "../src/i18n";
import type { ModSearchItem, ModVersionFile } from "../src/types";

const item = {
  title: "Test", author: "Example", description: "", source: "modrinth", contentKind: "mod",
  gallery: [], downloads: 123, updatedAt: "2026-01-02", categories: [],
} as ModSearchItem;
const versions = Array.from({ length: 7 }, (_, index) => ({
  id: String(index), versionNumber: "1.0." + index, publishedAt: "2026-01-02",
  fileSize: 2048, requiredDependencies: ["lib"],
} as ModVersionFile));
const noop = () => {};

test("preview limits releases, resolves dependencies and requires a target for install", () => {
  const html = renderToStaticMarkup(
    <CatalogProject item={item} instance={null} versions={versions} pending={false} error=""
      installed={false} queued={false} deps={{lib: "Mod Library"}} match setMatch={noop}
      install={noop} close={noop} t={LOCALES.ru} lang="ru" />
  );
  expect(html).toContain("Открыть страницу");
  expect(html).toContain("Все версии · 7");
  expect(html.match(/class="project-file"/g)).toHaveLength(5);
  expect(html).toContain("Mod Library");
  expect(html).toContain(LOCALES.ru.browse.noTargetInstance);
  expect(html.match(/disabled=""/g)).toHaveLength(5);
});

test("view switch indicates the current layout", () => {
  for (const mode of ["grid", "list"] as const) {
    const html = renderToStaticMarkup(<ViewSwitch mode={mode} onChange={noop} label="Вид каталога" />);
    const selected = mode === "grid" ? "Сетка" : "Список";
    expect(html).toContain('aria-label="' + selected + '" aria-pressed="true"');
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
  }
});
