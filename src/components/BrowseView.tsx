import { useText } from "../translate";
import { askConfirm } from "./Dialog";
import { useSession, useScroll, Skeleton } from "./WorkspaceUI";
import { enqueue, useJobs, Recommendations } from "./Downloads";
import React, { useRef, useEffect, useMemo, useState } from "react";
import { Check, Download, Package, Search } from "lucide-react";
import { api } from "../api";
import type { ContentKind, Instance, ModSearchItem, ModSource, ModVersionFile } from "../types";
import type { LocaleStrings } from "../i18n";
import {
  formatBytes,
  formatDownloads,
  formatShortDate,
  loaderDisplayName,
  loaderDotColor,
} from "../utils/format";
import { SlateCheckbox, SlateSegmented, SlateSelect, SlateSpinner, ViewSwitch } from "./SlateUI";

import { CatalogProject } from "./CatalogProject";
import "./catalog.css";

interface BrowseViewProps {
  t: LocaleStrings;
  lang: string;
  instances: Instance[];
  activeInstance: Instance | null;
  onSelectInstance: (id: string) => void;
  onInstalledMod: (msg: string) => void;
  onInstalledModpack: (inst: Instance) => void;
}

const PAGE = 24;
const cache = new Map<string, { time: number; items: ModSearchItem[]; totalHits: number; next: number }>();
export const BrowseView: React.FC<BrowseViewProps> = ({
  t,
  lang,
  instances,
  activeInstance,
  onSelectInstance,
  onInstalledMod,
  onInstalledModpack,
}) => {
  const tr = useText();
  const jobs = useJobs();
  const currentTarget = React.useRef(activeInstance?.id);
  currentTarget.current = activeInstance?.id;
  const [source, setSource] = useSession<"modrinth" | "github" | "curseforge">("browse.source", "modrinth");
  const [contentKind, setContentKind] = useSession<ContentKind>("browse.contentKind", "mod");
  const [query, setQuery] = useSession("browse.query", "");
  const [sort, setSort] = useSession("browse.sort", "relevance");
  const [matchInstance, setMatchInstance] = useSession("browse.matchInstance", true);
  const [items, setItems] = useState<ModSearchItem[]>([]);
  const [totalHits, setTotalHits] = useState(0);
  // Where the next page starts, and which search the shown results belong to.
  const [next, setNext] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState("");
  const searchKey = useRef("");
  const fetching = useRef("");
  const sentinel = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [installedIds, setInstalledIds] = useState<Set<string>>(new Set());
  const [installingId, setInstallingId] = useState<string | null>(null);

  const [selectedItem, setSelectedItem] = useState<ModSearchItem | null>(null);
  const [versions, setVersions] = useState<ModVersionFile[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(false);

  const [mode, setMode] = useState<"grid" | "list">(() =>
    localStorage.getItem("slate.catalog.view") === "grid" ? "grid" : "list",
  );
  const [projectMatch, setProjectMatch] = useState(true);
  const [versionError, setVersionError] = useState("");
  const scroller = useScroll("browse.scroll:" + mode, !!items.length);
  function openProject(item: ModSearchItem) {
    setProjectMatch(matchInstance);
    setVersionError("");
    setLoadingVersions(true);
    setSelectedItem(item);
  }
  const queued = (item: ModSearchItem) =>
    jobs.some((j) => j.id === activeInstance?.id + ":" + item.source + ":" + item.id);
  const [basket, choose] = useState<ModSearchItem[]>([]);
  const [planning, plan] = useState(false);
  const [deps, setDeps] = useState<Record<string, string>>({});
  useEffect(() => {
    choose([]);
  }, [activeInstance?.id, contentKind, source]);
  useEffect(() => {
    setDeps({});
    const ids = [...new Set(versions.flatMap((v) => v.requiredDependencies))]
      .filter((id) => /^[a-zA-Z0-9]+$/.test(id))
      .slice(0, 60);
    if (ids.length === 0 || source !== "modrinth") return;
    const controller = new AbortController();
    fetch("https://api.modrinth.com/v2/projects?ids=" + encodeURIComponent(JSON.stringify(ids)), {
      signal: controller.signal,
    })
      .then((r) => r.json())
      .then((rows: { id: string; title: string }[]) =>
        setDeps(Object.fromEntries(rows.map((r) => [r.id, r.title]))),
      )
      .catch(() => {});
    return () => controller.abort();
  }, [versions, source]);
  async function addBasket() {
    if (!activeInstance) return;
    plan(true);
    try {
      const list = [];
      for (const item of basket) {
        const [v] = await api.getModVersions({
          source: item.source,
          projectId: item.id,
          mcVersion: activeInstance.mcVersion,
          loader: activeInstance.loader,
        });
        if (!v) throw Error(tr("Нет совместимой версии для ") + item.title);
        list.push({ item, v });
      }
      if (currentTarget.current !== activeInstance.id) return;
      if (
        !(await askConfirm(
          tr("Добавить в очередь?\n") +
            list
              .map(
                ({ item, v }) =>
                  item.title +
                  " · " +
                  formatBytes(v.fileSize) +
                  (v.requiredDependencies.length ? tr(" · нужны ") + v.requiredDependencies.join(", ") : ""),
              )
              .join("\n"),
        ))
      )
        return;
      for (const { item, v } of list) void handleInstall(item, v.id);
      choose([]);
    } catch (e) {
      setError(String(e));
    } finally {
      plan(false);
    }
  }
  const instanceOptions = useMemo(
    () =>
      instances.map((i) => ({
        value: i.id,
        label: i.name,
        meta: `${i.mcVersion} · ${loaderDisplayName(i.loader)}`,
        dotColor: i.accentColor || loaderDotColor(i.loader),
      })),
    [instances],
  );

  const sortOptions = useMemo(
    () => [
      { value: "relevance", label: t.browse.sortRelevance },
      { value: "downloads", label: t.browse.sortDownloads },
      { value: "updated", label: t.browse.sortUpdated },
      { value: "newest", label: t.browse.sortNewest },
    ],
    [t],
  );

  useEffect(() => {
    if (!activeInstance || contentKind === "modpack") {
      setInstalledIds(new Set());
      return;
    }
    let cancelled = false;
    api
      .listInstalledContent(activeInstance.id, contentKind)
      .then((list) => {
        const s = new Set<string>();
        list.forEach((m) => {
          if (m.projectId) s.add(m.source + ":" + m.projectId);
        });
        if (!cancelled) setInstalledIds(s);
      })
      .catch(() => {
        if (!cancelled) setInstalledIds(new Set());
      });
    return () => {
      cancelled = true;
    };
  }, [activeInstance?.id, activeInstance?.modCount, contentKind]);

  useEffect(() => {
    let cancelled = false;
    const cacheKey = JSON.stringify([
      source,
      query,
      contentKind,
      sort,
      matchInstance,
      activeInstance?.loader,
      activeInstance?.mcVersion,
    ]);
    searchKey.current = cacheKey;
    setLoadingMore(false);
    setMoreError("");
    setNext(0);
    const old = cache.get(cacheKey);
    if (old && Date.now() - old.time < 180000) {
      setError(null);
      setItems(old.items);
      setTotalHits(old.totalHits);
      setNext(old.next);
      setLoading(false);
      return;
    }
    setLoading(true);
    const timer = setTimeout(() => {
      setLoading(true);
      setError(null);
      const useFilter = matchInstance && activeInstance !== null && contentKind !== "modpack";

      api
        .searchMods({
          source: source as ModSource,
          query,
          contentKind,
          mcVersion: useFilter ? activeInstance.mcVersion : null,
          loader: useFilter && contentKind === "mod" ? activeInstance.loader : null,
          sort,
          offset: 0,
          limit: PAGE,
        })
        .then((res) => {
          if (cancelled) return;
          if (cache.size >= 40) cache.delete(cache.keys().next().value!);
          const following = res.items.length ? PAGE : 0;
          cache.set(cacheKey, { time: Date.now(), items: res.items, totalHits: res.totalHits, next: following });
          setNext(following);
          setItems(res.items);
          setTotalHits(res.totalHits);
        })
        .catch((err) => {
          if (cancelled) return;
          setItems([]);
          setTotalHits(0);
          setError(String(err));
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    source,
    contentKind,
    query,
    sort,
    matchInstance,
    activeInstance?.id,
    activeInstance?.loader,
    activeInstance?.mcVersion,
  ]);

  const hasMore = !loading && !error && next > 0 && next < totalHits && (source !== "github" || next < 1000);
  const loadMore = async () => {
    const key = searchKey.current;
    if (!hasMore || fetching.current === key + next) return;
    fetching.current = key + next;
    setLoadingMore(true);
    setMoreError("");
    try {
      const useFilter = matchInstance && activeInstance !== null && contentKind !== "modpack";
      // One retry, and never wait forever for a lost request.
      const request = () => Promise.race([api.searchMods({
        source: source as ModSource,
        query,
        contentKind,
        mcVersion: useFilter ? activeInstance.mcVersion : null,
        loader: useFilter && contentKind === "mod" ? activeInstance.loader : null,
        sort,
        offset: next,
        limit: PAGE,
      }), new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), 25000))]);
      const res = await request().catch(() => request());
      if (searchKey.current !== key) return;
      const seen = new Set(items.map((i) => i.id));
      const all = [...items, ...res.items.filter((i) => !seen.has(i.id))];
      const following = res.items.length ? next + PAGE : 0;
      setItems(all);
      setNext(following);
      cache.set(key, { time: Date.now(), items: all, totalHits, next: following });
    } catch (err) {
      if (searchKey.current === key) setMoreError(String(err));
    } finally {
      fetching.current = "";
      if (searchKey.current === key) setLoadingMore(false);
    }
  };
  // Re-observing after every page also fills tall windows. An error waits for a click.
  useEffect(() => {
    if (!sentinel.current || !hasMore || loadingMore || moreError) return;
    const observer = new IntersectionObserver(
      (entries) => { if (entries[0].isIntersecting) void loadMore(); },
      { root: scroller.current, rootMargin: "600px" },
    );
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [hasMore, loadingMore, moreError, next, items]);

  useEffect(() => {
    const back = (e: Event) => {
      if (!selectedItem) return;
      e.preventDefault();
      setSelectedItem(null);
    };
    window.addEventListener("slate-back", back);
    return () => window.removeEventListener("slate-back", back);
  }, [selectedItem]);

  useEffect(() => {
    if (!selectedItem) {
      setVersions([]);
      return;
    }
    let cancelled = false;
    setLoadingVersions(true);
    setVersionError("");
    setVersions([]);
    const useFilter = projectMatch && activeInstance !== null && contentKind !== "modpack";
    api
      .getModVersions({
        source: selectedItem.source,
        projectId: selectedItem.id,
        mcVersion: useFilter ? activeInstance.mcVersion : null,
        loader: useFilter && contentKind === "mod" ? activeInstance.loader : null,
      })
      .then((v) => {
        if (!cancelled) setVersions(v);
      })
      .catch((e) => {
        if (!cancelled) setVersionError(String(e));
      })
      .finally(() => {
        if (!cancelled) setLoadingVersions(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    selectedItem?.id,
    selectedItem?.source,
    activeInstance?.id,
    activeInstance?.mcVersion,
    activeInstance?.loader,
    projectMatch,
    contentKind,
  ]);

  const handleInstall = async (item: ModSearchItem, versionId?: string) => {
    setInstallingId(item.id);
    setVersionError("");
    setError(null);
    try {
      if (item.contentKind === "modpack") {
        if (item.source === "modrinth") {
          const inst = await api.installModpack(item.id, versionId ?? null);
          onInstalledModpack(inst);
          return;
        }
        const res = await api.installFromUrl({
          url: item.websiteUrl,
          mode: "new_instance",
          newInstanceName: item.title,
        });
        if (res.createdInstance) {
          onInstalledModpack(res.createdInstance);
          return;
        }
      }

      if (!activeInstance) {
        setError(t.browse.noTargetInstance);
        return;
      }

      enqueue({
        id: activeInstance.id + ":" + item.source + ":" + item.id,
        title: item.title,
        run: async () => {
          const res = await api.installMod({
            source: item.source,
            instanceId: activeInstance.id,
            projectId: item.id,
            versionId: versionId ?? null,
            contentKind: item.contentKind,
            titleHint: item.title,
            authorHint: item.author,
            iconHint: item.iconUrl,
          });

          if (currentTarget.current === activeInstance.id)
            setInstalledIds((prev) => new Set(prev).add(item.source + ":" + item.id));
          const depSuffix = res.dependenciesInstalled > 0 ? ` (+${res.dependenciesInstalled})` : "";
          onInstalledMod(`${item.title}${depSuffix}`);
        },
      });
    } catch (err) {
      if (selectedItem) setVersionError(String(err));
      else setError(String(err));
    } finally {
      setInstallingId(null);
    }
  };

  return (
    <div className="catalog-page relative h-full flex overflow-hidden animate-page-enter">
      <div
        ref={scroller}
        inert={!!selectedItem}
        className="catalog-scroll min-w-0 flex-1 overflow-y-auto px-7 py-6"
      >
        <div className="max-w-[1360px] mx-auto flex flex-col gap-4">
          {/* Header + Source Switcher */}
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <h1 className="text-[28px] leading-[1.15] font-medium text-[#ededed] tracking-[-0.015em]">
              {t.browse.title}
            </h1>

            <div className="flex items-center gap-2.5 flex-wrap">
              {instances.length > 0 && contentKind !== "modpack" && (
                <SlateSelect
                  value={activeInstance?.id ?? ""}
                  options={instanceOptions}
                  onChange={onSelectInstance}
                  align="right"
                  className="w-[230px]"
                />
              )}

              <SlateSegmented<"modrinth" | "github" | "curseforge">
                value={source}
                onChange={(v) => {
                  setSource(v);
                  if (v === "curseforge" && contentKind === "modpack") setContentKind("mod");
                  setSelectedItem(null);
                }}
                options={[
                  { value: "modrinth", label: t.browse.sourceModrinth },
                  { value: "curseforge", label: "CurseForge" },
                  { value: "github", label: t.browse.sourceGithub },
                ]}
              />
            </div>
          </div>

          {/* Search & filter bar */}
          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="relative flex-1 min-w-[180px]">
              <Search
                size={15}
                strokeWidth={1.5}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-[#85858b]"
              />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.common.search}
                className="w-full h-9 pl-9 pr-3 rounded-[8px] bg-[#19191b] border border-[rgba(237,237,237,0.08)] focus:border-[rgba(237,237,237,0.2)] text-[14px] text-[#ededed] placeholder:text-[#85858b] t-fast"
              />
            </div>

            <SlateSegmented<ContentKind>
              value={contentKind}
              onChange={(v) => {
                setContentKind(v);
                setSelectedItem(null);
              }}
              options={[
                { value: "mod", label: t.browse.kindMod },
                { value: "resourcepack", label: t.browse.kindResourcepack },
                { value: "shader", label: t.browse.kindShader },
                ...(source === "curseforge"
                  ? []
                  : [{ value: "modpack" as const, label: t.browse.kindModpack }]),
              ]}
              className="shrink-0"
            />

            <SlateSelect
              value={sort}
              options={sortOptions}
              onChange={setSort}
              align="right"
              className="w-[152px] shrink-0"
            />

            {activeInstance && contentKind !== "modpack" && (
              <div className="h-9 px-2.5 rounded-[8px] bg-[#19191b] border border-[rgba(237,237,237,0.08)] flex items-center shrink-0">
                <SlateCheckbox
                  checked={matchInstance}
                  onChange={setMatchInstance}
                  label={<span className="font-mono-num text-[#ededed]">{activeInstance.mcVersion}</span>}
                />
              </div>
            )}
          </div>

          {/* Results count meta */}
          <div className="catalog-toolbar flex flex-wrap items-center gap-3 text-[12px] text-[#85858b]">
            <span className="font-mono-num flex items-center gap-2">
              {loading && <SlateSpinner size={12} />}
              <span>
                {loading
                  ? t.common.loading
                  : `${totalHits.toLocaleString()} · ${
                      source === "modrinth" ? "Modrinth" : source === "curseforge" ? "CurseForge" : "GitHub"
                    }`}
              </span>
            </span>
            <span className="flex-1">{t.browse.dependenciesNotice}</span>
            {activeInstance && source === "modrinth" && contentKind === "mod" && (
              <Recommendations
                key={[activeInstance.id, activeInstance.mcVersion, activeInstance.loader].join(":")}
                instance={activeInstance}
                done={onInstalledMod}
              />
            )}
            <ViewSwitch
              label={tr("Вид каталога")}
              mode={mode}
              onChange={(id) => {
                localStorage.setItem("slate.catalog.view", id);
                setMode(id);
              }}
            />
          </div>

          {!!basket.length && (
            <div className="sticky top-0 z-10 rounded-xl bg-[var(--bg-raised)] p-3 flex justify-between text-[13px]">
              <button disabled={planning} onClick={addBasket}>
                {planning ? tr("Проверка…") : tr("Добавить в очередь · ") + basket.length}
              </button>
              <button disabled={planning} onClick={() => choose([])}>
                {tr("Очистить")}
              </button>
            </div>
          )}
          {loading && !items.length ? (
            <Skeleton />
          ) : error ? (
            <div className="p-4 rounded-[10px] bg-[#e5484d]/10 border border-[#e5484d]/25 text-[13px] text-[#e5484d]">
              {error}
            </div>
          ) : items.length === 0 && !loading ? (
            <div className="py-16 text-center text-[14px] text-[#85858b]">{t.common.noResults}</div>
          ) : (
            <div className={"catalog-results catalog-" + mode + (loading ? " stale-results" : "")} inert={loading}>
              {items.map((item) => {
                const installed = installedIds.has(item.source + ":" + item.id);
                const installing = installingId === item.id || queued(item);
                return (
                  <article className="catalog-result" key={item.source + ":" + item.id}>
                    {contentKind === "mod" && activeInstance && !installed && !installing && (
                      <div className="catalog-check">
                        <SlateCheckbox
                          label={<span className="sr-only">{item.title}</span>}
                          disabled={planning}
                          checked={basket.some((m) => m.id === item.id)}
                          onChange={(v) =>
                            choose((p) => (v ? [...p, item] : p.filter((m) => m.id !== item.id)))
                          }
                        />
                      </div>
                    )}
                    <button
                      className="catalog-open"
                      aria-label={item.title}
                      onClick={() => openProject(item)}
                    />
                    <div className="catalog-icon">
                      {item.iconUrl ? (
                        <img alt="" src={item.iconUrl} loading="lazy" />
                      ) : (
                        <Package size={22} />
                      )}
                    </div>
                    <div className="catalog-name">
                      <h2>{item.title}</h2>
                      <span>{item.author}</span>
                    </div>
                    <div className="catalog-summary">
                      <p>{item.description}</p>
                      {!!item.categories.length && <small>{item.categories.slice(0, 4).join(" · ")}</small>}
                    </div>
                    <div className="catalog-footer">
                      <div className="catalog-stats font-mono-num">
                        <span>
                          <Download size={12} />
                          {formatDownloads(item.downloads)}
                        </span>
                        <small>{formatShortDate(item.updatedAt, lang)}</small>
                      </div>
                      {installed ? (
                        <span className="project-installed">
                          <Check size={14} />
                          {t.common.installed}
                        </span>
                      ) : (
                        <button
                          className="catalog-action"
                          disabled={
                            installing ||
                            (contentKind !== "modpack" && contentKind !== "mod" && !activeInstance)
                          }
                          onClick={() => (contentKind === "mod" ? openProject(item) : handleInstall(item))}
                        >
                          {installing ? <SlateSpinner size={14} /> : <Download size={14} />}
                          {installing
                            ? t.common.installing
                            : contentKind === "modpack"
                              ? t.browse.installAsInstance
                              : contentKind === "mod"
                                ? tr("Версии")
                                : t.common.install}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          <div ref={sentinel} className="min-h-px flex justify-center text-[12px] text-[#85858b]">
            {loadingMore && <SlateSpinner size={16} />}
            {moreError && <button className="text-[#e5484d] cursor-pointer" onClick={() => void loadMore()}>{tr("Не удалось загрузить ещё. Повторить")}</button>}
          </div>
        </div>
      </div>

      {selectedItem && (
        <CatalogProject
          item={selectedItem}
          instance={activeInstance}
          versions={versions}
          pending={loadingVersions}
          error={versionError}
          installed={installedIds.has(selectedItem.source + ":" + selectedItem.id)}
          queued={queued(selectedItem) || installingId === selectedItem.id}
          deps={deps}
          match={projectMatch}
          setMatch={setProjectMatch}
          install={handleInstall}
          close={() => setSelectedItem(null)}
          t={t}
          lang={lang}
        />
      )}
    </div>
  );
};
