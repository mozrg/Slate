import { useText } from "../translate";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Maximize2,
  Package,
  X,
} from "lucide-react";
import { api } from "../api";
import { Lightbox } from "./Lightbox";
import { ProjectDescription } from "./ProjectDescription";
import { Translation } from "./Downloads";
import { SlateCheckbox, SlateSpinner } from "./SlateUI";
import type { Instance, ModSearchItem, ModVersionFile } from "../types";
import type { LocaleStrings } from "../i18n";
import { formatBytes, formatDownloads, formatShortDate, loaderDisplayName } from "../utils/format";

interface Props {
  item: ModSearchItem;
  instance: Instance | null;
  versions: ModVersionFile[];
  pending: boolean;
  error: string;
  installed: boolean;
  queued: boolean;
  deps: Record<string, string>;
  match: boolean;
  setMatch: (value: boolean) => void;
  install: (item: ModSearchItem, version: string) => void;
  close: () => void;
  t: LocaleStrings;
  lang: string;
}

function Gallery({ images }: { images: string[] }) {
  const tr = useText();
  const [index, show] = useState(0);
  const [zoom, setZoom] = useState(false);
  if (!images.length) return null;
  return (
    <figure className="catalog-gallery">
      <img loading="lazy" src={images[index]} alt={tr("Снимок ") + (index + 1)} className="cursor-zoom-in" onClick={() => setZoom(true)} />
      {zoom && <Lightbox images={images} start={index} close={() => setZoom(false)} />}
      {images.length > 1 && (
        <div>
          <button
            aria-label={tr("Предыдущий снимок")}
            onClick={() => show((index + images.length - 1) % images.length)}
          >
            <ChevronLeft size={16} />
          </button>
          <span>
            {index + 1} / {images.length}
          </span>
          <button aria-label={tr("Следующий снимок")} onClick={() => show((index + 1) % images.length)}>
            <ChevronRight size={16} />
          </button>
        </div>
      )}
    </figure>
  );
}

export function CatalogProject({
  item,
  instance,
  versions,
  pending,
  error,
  installed,
  queued,
  deps,
  match,
  setMatch,
  install,
  close,
  t,
  lang,
}: Props) {
  const tr = useText();
  const [full, expand] = useState(false);
  const [query, filter] = useState("");
  const [limit, more] = useState(12);
  const back = useRef<HTMLButtonElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const opener = useRef(typeof document === "undefined" ? null : document.activeElement);
  const isPack = item.contentKind === "modpack";
  const source =
    item.source === "github" ? "GitHub" : item.source === "curseforge" ? "CurseForge" : "Modrinth";
  const term = query.trim().toLowerCase();
  const filtered = term
    ? versions.filter((v) =>
        [v.versionNumber, v.name, v.fileName, ...v.gameVersions, ...v.loaders]
          .join(" ")
          .toLowerCase()
          .includes(term),
      )
    : versions;
  useLayoutEffect(() => {
    back.current?.focus({ preventScroll: true });
    if (viewport.current) viewport.current.scrollTop = 0;
  }, [full]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || (e.altKey && e.key === "ArrowLeft")) {
        e.preventDefault();
        close();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);
  useEffect(
    () => () => {
      const el = opener.current;
      if (el instanceof HTMLElement) el.focus({ preventScroll: true });
    },
    [],
  );
  return (
    <div className={"project-layer " + (full ? "project-full" : "project-preview")}>
      {!full && <div className="project-dim" onClick={close} />}
      <aside role="dialog" aria-label={item.title} className="project-view animate-page-enter">
        <div className="project-controls">
          {full ? (
            <button ref={back} className="catalog-action" onClick={close}>
              <ArrowLeft size={16} />{tr("К результатам")}
            </button>
          ) : (
            <button ref={back} className="catalog-action" onClick={() => expand(true)}>
              <Maximize2 size={15} />
              {tr("Открыть страницу")}
            </button>
          )}
          <button
            className="catalog-action"
            onClick={() => api.openExternal(item.websiteUrl)}
            title={t.browse.openWebsite}
          >
            {source}
            <ExternalLink size={14} />
          </button>
          {!full && (
            <button aria-label={tr("Закрыть")} className="catalog-action" onClick={close}>
              <X size={16} />
            </button>
          )}
        </div>
        <div className="project-scroll" ref={viewport}>
          <div className="project-body">
            <div className="project-header">
              {item.iconUrl ? <img alt="" src={item.iconUrl} /> : <Package size={36} />}
              <div>
                <h2>{item.title}</h2>
                <p>
                  {[
                    item.author,
                    formatDownloads(item.downloads) + (item.source === "github" ? tr(" звёзд") : tr(" загрузок")),
                    formatShortDate(item.updatedAt, lang),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              {installed && (
                <span className="project-installed">
                  <Check size={16} />
                  {t.common.installed}
                </span>
              )}
            </div>
            <div className="project-columns">
              <div className="project-info">
                {full && <Gallery images={item.gallery} />}
                <p>{item.description}</p>
                {item.description && <Translation text={item.description} />}
                {full && !!item.categories.length && (
                  <p className="project-categories">{item.categories.join(" · ")}</p>
                )}
                {!full && !!item.gallery.length && <Gallery images={item.gallery} />}
                {full && <ProjectDescription item={item} />}
              </div>
              <section className="project-files">
                <h3>{t.browse.versionsTitle}</h3>
                {!isPack &&
                  (instance ? (
                    <>
                      <p className="project-target">
                        {instance.name} · {loaderDisplayName(instance.loader)} {instance.mcVersion}
                      </p>
                      <SlateCheckbox
                        checked={match}
                        onChange={setMatch}
                        label={tr("Только для выбранной сборки")}
                      />
                    </>
                  ) : (
                    <p>{t.browse.noTargetInstance}</p>
                  ))}
                {full && (
                  <input
                    type="search"
                    aria-label={tr("Найти версию")}
                    value={query}
                    onChange={(e) => {
                      filter(e.target.value);
                      more(12);
                    }}
                    placeholder={tr("Версия, загрузчик или Minecraft")}
                  />
                )}
                {error && <p role="alert">{error}</p>}
                {pending ? (
                  <div className="flex items-center gap-2">
                    <SlateSpinner size={15} />
                    {t.common.loading}
                  </div>
                ) : !filtered.length && !error ? (
                  <p>{t.common.noResults}</p>
                ) : (
                  filtered.slice(0, full ? limit : 5).map((v) => (
                    <div key={v.id} className="project-file">
                      <div>
                        <strong>{v.versionNumber}</strong>
                        <small>
                          {[
                            v.fileSize ? formatBytes(v.fileSize) : "",
                            formatShortDate(v.publishedAt, lang),
                            v.versionType,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </small>
                      </div>
                      <button
                        className="catalog-action"
                        disabled={queued || (!isPack && !instance)}
                        onClick={() => install(item, v.id)}
                      >
                        {queued ? <SlateSpinner size={14} /> : <Download size={14} />}
                        {queued ? t.common.installing : t.common.install}
                      </button>
                      {full && (
                        <small>
                          {[
                            v.fileName,
                            v.loaders.join(", "),
                            v.gameVersions.length ? "Minecraft " + v.gameVersions.join(", ") : "",
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </small>
                      )}
                      {!!v.requiredDependencies.length && (
                        <p>{tr("Зависимости ·")} {v.requiredDependencies.map((id) => deps[id] || id).join(", ")}</p>
                      )}
                    </div>
                  ))
                )}
                {!pending && filtered.length > (full ? limit : 5) && (
                  <button className="catalog-action" onClick={() => (full ? more(limit + 12) : expand(true))}>
                    {full ? tr("Показать ещё") : tr("Все версии · ") + versions.length}
                  </button>
                )}
              </section>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
