import {useSession,useScroll,Skeleton} from "./WorkspaceUI"
import {enqueue, useJobs, Translation, Recommendations} from "./Downloads";
import React, { useEffect, useMemo, useState } from "react";
import {
  Check,
  Download,
  ExternalLink,
  Package,
  Search,
  X,
} from "lucide-react";
import { api } from "../api";
import type {
  ContentKind,
  Instance,
  ModSearchItem,
  ModSource,
  ModVersionFile,
} from "../types";
import type { LocaleStrings } from "../i18n";
import {
  formatBytes,
  formatDownloads,
  formatShortDate,
  loaderDisplayName,
  loaderDotColor,
} from "../utils/format";
import {
  SlateCheckbox,
  SlateSegmented,
  SlateSelect,
  SlateSpinner,
} from "./SlateUI";

interface BrowseViewProps {
  t: LocaleStrings;
  lang: string;
  instances: Instance[];
  activeInstance: Instance | null;
  onSelectInstance: (id: string) => void;
  onInstalledMod: (msg: string) => void;
  onInstalledModpack: (inst: Instance) => void;
}

const cache=new Map<string,{time:number,items:ModSearchItem[],totalHits:number}>();
export const BrowseView: React.FC<BrowseViewProps> = ({
  t,
  lang,
  instances,
  activeInstance,
  onSelectInstance,
  onInstalledMod,
  onInstalledModpack,
}) => {
  const jobs=useJobs();
  const currentTarget=React.useRef(activeInstance?.id);
  currentTarget.current=activeInstance?.id;
  const [source, setSource] = useSession<"modrinth" | "github" | "curseforge">("browse.source","modrinth");
  const [contentKind, setContentKind] = useSession<ContentKind>("browse.contentKind","mod");
  const [query, setQuery] = useSession("browse.query","");
  const [sort, setSort] = useSession("browse.sort","relevance");
  const [matchInstance, setMatchInstance] = useSession("browse.matchInstance",true);
  const [items, setItems] = useState<ModSearchItem[]>([]);
  const [totalHits, setTotalHits] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [installedIds, setInstalledIds] = useState<Set<string>>(new Set());
  const [installingId, setInstallingId] = useState<string | null>(null);

  const [selectedItem, setSelectedItem] = useState<ModSearchItem | null>(null);
  const [versions, setVersions] = useState<ModVersionFile[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(false);

  const scroller=useScroll("browse.scroll",!!items.length)
  const [basket,choose]=useState<ModSearchItem[]>([])
  const [planning,plan]=useState(false)
  const [deps,setDeps]=useState<Record<string,string>>({})
  useEffect(()=>{choose([])},[activeInstance?.id,contentKind,source])
  useEffect(()=>{
    const ids=[...new Set(versions.slice(0,20).flatMap(v=>v.requiredDependencies))].filter(id=>/^[a-zA-Z0-9]+$/.test(id)).slice(0,60)
    if(!ids.length||source!=="modrinth")return
    const controller=new AbortController()
    fetch("https://api.modrinth.com/v2/projects?ids="+encodeURIComponent(JSON.stringify(ids)),{signal:controller.signal})
      .then(r=>r.json()).then((rows:{id:string,title:string}[])=>setDeps(Object.fromEntries(rows.map(r=>[r.id,r.title])))).catch(()=>{})
    return ()=>controller.abort()
  },[versions,source])
  async function addBasket(){
    if(!activeInstance)return
    plan(true)
    try{
      const list=[]
      for(const item of basket){
        const [v]=await api.getModVersions({source:item.source,projectId:item.id,mcVersion:activeInstance.mcVersion,loader:activeInstance.loader})
        if(!v)throw Error("Нет совместимой версии для "+item.title)
        list.push({item,v})
      }
      if(currentTarget.current!==activeInstance.id)return
      if(!confirm("Добавить в очередь?\n"+list.map(({item,v})=>item.title+" · "+formatBytes(v.fileSize)+(v.requiredDependencies.length?" · нужны "+v.requiredDependencies.join(", "):"")).join("\n")))return
      for(const {item,v} of list)void handleInstall(item,v.id)
      choose([])
    }catch(e){setError(String(e))}finally{plan(false)}
  }
  const instanceOptions = useMemo(
    () =>
      instances.map((i) => ({
        value: i.id,
        label: i.name,
        meta: `${i.mcVersion} · ${loaderDisplayName(i.loader)}`,
        dotColor: i.accentColor || loaderDotColor(i.loader),
      })),
    [instances]
  );

  const sortOptions = useMemo(
    () => [
      { value: "relevance", label: t.browse.sortRelevance },
      { value: "downloads", label: t.browse.sortDownloads },
      { value: "updated", label: t.browse.sortUpdated },
      { value: "newest", label: t.browse.sortNewest },
    ],
    [t]
  );

  useEffect(() => {
    if (!activeInstance || contentKind === "modpack") {
      setInstalledIds(new Set());
      return;
    }
    api
      .listInstalledContent(activeInstance.id, contentKind)
      .then((list) => {
        const s = new Set<string>();
        list.forEach((m) => {
          if (m.projectId) s.add(m.projectId);
        });
        setInstalledIds(s);
      })
      .catch(() => setInstalledIds(new Set()));
  }, [activeInstance?.id, activeInstance?.modCount, contentKind]);

  useEffect(() => {
    let cancelled = false;
    const cacheKey=JSON.stringify([source,query,contentKind,sort,matchInstance,activeInstance?.loader,activeInstance?.mcVersion]);
    const old=cache.get(cacheKey);
    if(old&&Date.now()-old.time<180000){
      setError(null);setItems(old.items);setTotalHits(old.totalHits);setLoading(false);return
    }
    setItems([]);
    setLoading(true);
    const timer = setTimeout(() => {
      setLoading(true);
      setError(null);
      const useFilter =
        matchInstance && activeInstance !== null && contentKind !== "modpack";

      api
        .searchMods({
          source: source as ModSource,
          query,
          contentKind,
          mcVersion: useFilter ? activeInstance.mcVersion : null,
          loader:
            useFilter && contentKind === "mod" ? activeInstance.loader : null,
          sort,
          offset: 0,
          limit: 24,
        })
        .then((res) => {
          if (cancelled) return;
          if(cache.size>=40)cache.delete(cache.keys().next().value!);
          cache.set(cacheKey,{time:Date.now(),items:res.items,totalHits:res.totalHits});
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
    return () => { cancelled = true; clearTimeout(timer); };
  }, [source, contentKind, query, sort, matchInstance, activeInstance?.id, activeInstance?.loader, activeInstance?.mcVersion]);

  useEffect(() => {
    if (!selectedItem) {
      setVersions([]);
      return;
    }
    let cancelled = false;
    setLoadingVersions(true);
    const useFilter =
      matchInstance && activeInstance !== null && contentKind !== "modpack";
    api
      .getModVersions({
        source: selectedItem.source,
        projectId: selectedItem.id,
        mcVersion: useFilter ? activeInstance.mcVersion : null,
        loader:
          useFilter && contentKind === "mod" ? activeInstance.loader : null,
      })
      .then((v) => {
        if (!cancelled) setVersions(v);
      })
      .catch(() => {
        if (!cancelled) setVersions([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingVersions(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedItem?.id, selectedItem?.source, activeInstance?.id, matchInstance, contentKind]);

  const handleInstall = async (item: ModSearchItem, versionId?: string) => {
    setInstallingId(versionId ?? item.id);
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

      enqueue({id:activeInstance.id+":"+item.source+":"+item.id,title:item.title,run:async()=>{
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

      if(currentTarget.current===activeInstance.id)setInstalledIds((prev) => new Set(prev).add(item.id));
      const depSuffix =
        res.dependenciesInstalled > 0 ? ` (+${res.dependenciesInstalled})` : "";
      onInstalledMod(`${item.title}${depSuffix}`);
      }});
    } catch (err) {
      setError(String(err));
    } finally {
      setInstallingId(null);
    }
  };

  return (
    <div className="h-full flex overflow-hidden animate-page-enter">
      <div ref={scroller} className="flex-1 overflow-y-auto px-8 py-6">
        <div className="max-w-[1360px] mx-auto flex flex-col gap-5">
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

          {activeInstance&&source==="modrinth"&&contentKind==="mod"&&<Recommendations key={[activeInstance.id,activeInstance.mcVersion,activeInstance.loader].join(":")} instance={activeInstance} done={onInstalledMod}/>}
          {/* Search & filter bar */}
          <div className="flex items-center gap-2.5 flex-wrap xl:flex-nowrap">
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
                ...(source === "curseforge" ? [] : [{ value: "modpack" as const, label: t.browse.kindModpack }]),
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
                  label={
                    <span className="font-mono-num text-[#ededed]">
                      {activeInstance.mcVersion}
                    </span>
                  }
                />
              </div>
            )}
          </div>

          {/* Results count meta */}
          <div className="flex items-center justify-between text-[12px] text-[#85858b]">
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
            <span>{t.browse.dependenciesNotice}</span>
          </div>

          {!!basket.length&&<div className="sticky top-0 z-10 rounded-xl bg-[var(--bg-raised)] p-3 flex justify-between text-[13px]">
            <button disabled={planning} onClick={addBasket}>{planning?"Проверка…":"Добавить в очередь · "+basket.length}</button>
            <button disabled={planning} onClick={()=>choose([])}>Очистить</button>
          </div>}
          {loading&&!items.length?<Skeleton/>:error ? (
            <div className="p-4 rounded-[10px] bg-[#e5484d]/10 border border-[#e5484d]/25 text-[13px] text-[#e5484d]">
              {error}
            </div>
          ) : items.length === 0 && !loading ? (
            <div className="py-16 text-center text-[14px] text-[#85858b]">
              {t.common.noResults}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {items.map((item, idx) => {
                const isInstalled = installedIds.has(item.id);
                const isInstalling = installingId === item.id || jobs.some(j=>j.id===activeInstance?.id+":"+item.source+":"+item.id);
                const isSelected = selectedItem?.id === item.id;

                return (
                  <div
                    key={`${item.source}-${item.id}`}
                    style={{ "--stagger-i": idx } as React.CSSProperties}
                    onClick={() => setSelectedItem(item)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") setSelectedItem(item);
                    }}
                    className={`p-4 rounded-[12px] border flex items-center gap-4 t-fast cursor-pointer animate-stagger ${
                      isSelected
                        ? "surface-active"
                        : "bg-[#19191b] border-[rgba(237,237,237,0.08)] hover:border-[rgba(237,237,237,0.16)]"
                    }`}
                  >
                    {contentKind==="mod"&&activeInstance&&!isInstalled&&!isInstalling&&<div onClick={e=>e.stopPropagation()}><SlateCheckbox label={<span className="sr-only">{item.title}</span>} disabled={planning} checked={basket.some(m=>m.id===item.id)} onChange={v=>choose(p=>v?[...p,item]:p.filter(m=>m.id!==item.id))}/></div>}
                    {item.iconUrl ? (
                      <img
                        src={item.iconUrl}
                        alt={item.title}
                        loading="lazy"
                        className="w-12 h-12 rounded-[8px] object-cover bg-[#141415] border border-[rgba(237,237,237,0.08)] shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-[8px] bg-[#232325] border border-[rgba(237,237,237,0.08)] flex items-center justify-center shrink-0 text-[#85858b]">
                        <Package size={18} strokeWidth={1.5} />
                      </div>
                    )}

                    <div className="flex-1 min-w-0 flex flex-col gap-1">
                      <div className="flex items-baseline gap-2 min-w-0">
                        <span className="text-[15px] font-medium text-[#ededed] truncate">
                          {item.title}
                        </span>
                        <span className="text-[12px] text-[#85858b] shrink-0">
                          {item.author}
                        </span>
                      </div>
                      <p className="text-[13px] text-[#a1a1a6] truncate">
                        {item.description}
                      </p>
                      {item.categories.length > 0 && (
                        <div className="font-mono-num text-[11px] text-[#85858b] truncate">
                          {item.categories.slice(0, 4).join(" · ")}
                        </div>
                      )}
                    </div>

                    <div className="hidden md:flex flex-col items-end gap-0.5 shrink-0 w-24 font-mono-num">
                      <span className="text-[13px] text-[#ededed]">
                        {formatDownloads(item.downloads)}
                      </span>
                      <span className="text-[11px] text-[#85858b]">
                        {formatShortDate(item.updatedAt, lang)}
                      </span>
                    </div>

                    <div
                      className="shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {isInstalled ? (
                        <span className="h-9 w-[124px] justify-center rounded-[8px] bg-[#4cc38a]/12 border border-[#4cc38a]/25 text-[#4cc38a] text-[12px] font-medium inline-flex items-center gap-1.5">
                          <Check size={14} strokeWidth={1.75} />
                          <span>{t.common.installed}</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={
                            isInstalling ||
                            (item.contentKind !== "modpack" && !activeInstance)
                          }
                          onClick={() => item.contentKind==="mod"?setSelectedItem(item):handleInstall(item)}
                          className="h-9 w-[124px] justify-center rounded-[8px] bg-[#232325] hover:bg-[#ededed] hover:text-[#141415] disabled:opacity-40 border border-[rgba(237,237,237,0.1)] text-[13px] font-medium text-[#ededed] inline-flex items-center gap-1.5 t-fast active:scale-[0.97] cursor-pointer"
                        >
                          {isInstalling ? (
                            <SlateSpinner size={13} className="text-current" />
                          ) : (
                            <Download size={14} strokeWidth={1.5} />
                          )}
                          <span>
                            {isInstalling
                              ? t.common.installing
                              : item.contentKind === "modpack"
                                ? t.browse.installAsInstance
                                : item.contentKind==="mod"?"Версии":t.common.install}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Right Project Detail Drawer */}
      {selectedItem && (
        <aside
          key={selectedItem.id}
          className="w-[360px] shrink-0 bg-[#0f0f10] border-l border-[rgba(237,237,237,0.08)] flex flex-col overflow-hidden animate-drawer-right"
        >
          <div className="p-5 border-b border-[rgba(237,237,237,0.08)] flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {selectedItem.iconUrl ? (
                <img
                  src={selectedItem.iconUrl}
                  alt={selectedItem.title}
                  className="w-11 h-11 rounded-[8px] object-cover bg-[#19191b] border border-[rgba(237,237,237,0.08)] shrink-0"
                />
              ) : (
                <div className="w-11 h-11 rounded-[8px] bg-[#19191b] flex items-center justify-center shrink-0 text-[#85858b]">
                  <Package size={16} strokeWidth={1.5} />
                </div>
              )}
              <div className="min-w-0">
                <h3 className="text-[15px] font-medium text-[#ededed] truncate">
                  {selectedItem.title}
                </h3>
                <div className="text-[12px] text-[#85858b] truncate">
                  {selectedItem.author} · {formatDownloads(selectedItem.downloads)}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedItem(null)}
              className="w-7 h-7 rounded-[6px] hover:bg-[#19191b] flex items-center justify-center text-[#85858b] hover:text-[#ededed] t-fast cursor-pointer shrink-0"
            >
              <X size={15} strokeWidth={1.5} />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-4">
            <p className="text-[13px] text-[#a1a1a6] leading-5">
              {selectedItem.description}
            </p>

            <Translation key={selectedItem.id} text={selectedItem.description}/>
            {selectedItem.gallery.length > 0 && (
              <div className="grid grid-cols-2 gap-2">
                {selectedItem.gallery.slice(0, 2).map((imgUrl, idx) => (
                  <img
                    key={idx}
                    src={imgUrl}
                    alt=""
                    loading="lazy"
                    className="w-full h-24 object-cover rounded-[8px] border border-[rgba(237,237,237,0.08)] bg-[#19191b]"
                  />
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => api.openExternal(selectedItem.websiteUrl)}
              className="h-8 px-3 rounded-[8px] bg-[#19191b] hover:bg-[#232325] border border-[rgba(237,237,237,0.08)] text-[12px] text-[#a1a1a6] hover:text-[#ededed] flex items-center justify-center gap-1.5 t-fast active:scale-[0.98] cursor-pointer"
            >
              <ExternalLink size={13} strokeWidth={1.5} />
              <span>{t.browse.openWebsite}</span>
            </button>

            <div className="pt-2 border-t border-[rgba(237,237,237,0.08)] flex flex-col gap-2">
              <div className="text-[12px] text-[#85858b]">
                {t.browse.versionsTitle}
              </div>

              {loadingVersions ? (
                <div className="py-6 flex items-center justify-center gap-2 text-[12px] text-[#85858b]">
                  <SlateSpinner size={14} />
                  <span>{t.common.loading}</span>
                </div>
              ) : versions.length === 0 ? (
                <div className="py-6 text-center text-[12px] text-[#85858b]">
                  {t.common.noResults}
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {versions.slice(0, 15).map((ver) => (
                    <div
                      key={ver.id}
                      className="p-2.5 rounded-[8px] bg-[#19191b] border border-[rgba(237,237,237,0.08)] flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-mono-num text-[12px] text-[#ededed] truncate">
                          {ver.versionNumber}
                        </div>
                        <div className="font-mono-num text-[11px] text-[#85858b] truncate">
                          {formatBytes(ver.fileSize)} ·{" "}
                          {formatShortDate(ver.publishedAt, lang)}
                          {!!ver.requiredDependencies.length&&<p className="whitespace-normal break-words">Нужны: {ver.requiredDependencies.map(id=>deps[id]||id).join(", ")}</p>}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={installingId === ver.id||jobs.some(j=>j.id===activeInstance?.id+":"+selectedItem.source+":"+selectedItem.id)}
                        onClick={() => handleInstall(selectedItem, ver.id)}
                        className="h-7 px-2.5 rounded-[6px] bg-[#232325] hover:bg-[#ededed] hover:text-[#141415] text-[12px] text-[#ededed] shrink-0 t-fast active:scale-[0.96] cursor-pointer"
                      >
                        {installingId === ver.id ? (
                          <SlateSpinner size={12} className="text-current" />
                        ) : (
                          t.common.install
                        )}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </aside>
      )}
    </div>
  );
};
