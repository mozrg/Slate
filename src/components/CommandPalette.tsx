import React, { useEffect, useMemo, useState } from "react";
import {
  Compass,
  Layers,
  Link2,
  Play,
  Plus,
  Radio,
  Search,
  SlidersHorizontal,
  Terminal,
  Upload,
  User,
} from "lucide-react";
import type { Instance, NavPage } from "../types";
import type { LocaleStrings } from "../i18n";
import { loaderDisplayName, loaderDotColor } from "../utils/format";

interface CommandPaletteProps {
  t: LocaleStrings;
  instances: Instance[];
  onClose: () => void;
  onNavigate: (page: NavPage, instanceId?:string) => void;
  onSelectInstance: (id: string) => void;
  onLaunchInstance: (inst: Instance) => void;
  onCreateInstance: () => void;
  onOpenUrlImport: () => void;
  onImportFile: () => void;
}

interface PaletteEntry {
  id: string;
  group: string;
  label: string;
  meta?: string;
  dotColor?: string;
  icon?: React.FC<{ size?: number; strokeWidth?: number; className?: string }>;
  run: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  t,
  instances,
  onClose,
  onNavigate,
  onSelectInstance,
  onLaunchInstance,
  onCreateInstance,
  onOpenUrlImport,
  onImportFile,
}) => {
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);

  const entries = useMemo<PaletteEntry[]>(() => {
    const list: PaletteEntry[] = [
      {
        id: "act-new",
        group: t.palette.groupActions,
        label: t.instances.newInstance,
        icon: Plus,
        run: () => {
          onClose();
          onCreateInstance();
        },
      },
      {
        id: "act-import-file",
        group: t.palette.groupActions,
        label: t.instances.importFile,
        icon: Upload,
        run: () => {
          onClose();
          onImportFile();
        },
      },
      {
        id: "act-url",
        group: t.palette.groupActions,
        label: t.import.urlTitle,
        icon: Link2,
        run: () => {
          onClose();
          onOpenUrlImport();
        },
      },
      ...instances.map((inst) => ({
        id: `inst-open-${inst.id}`,
        group: t.palette.groupInstances,
        label: inst.name,
        meta: `${inst.mcVersion} · ${loaderDisplayName(inst.loader)}`,
        dotColor: inst.accentColor || loaderDotColor(inst.loader),
        run: () => {
          onSelectInstance(inst.id);
          onNavigate("instances",inst.id);
          onClose();
        },
      })),
      ...instances.slice(0, 3).map((inst) => ({
        id: `inst-play-${inst.id}`,
        group: t.palette.groupActions,
        label: `${t.instances.play} · ${inst.name}`,
        meta: inst.mcVersion,
        icon: Play,
        run: () => {
          onSelectInstance(inst.id);
          onLaunchInstance(inst);
          onClose();
        },
      })),
      {
        id: "nav-instances",
        group: t.palette.groupNavigation,
        label: t.nav.instances,
        icon: Layers,
        run: () => {
          onNavigate("instances");
          onClose();
        },
      },
      {
        id: "nav-browse",
        group: t.palette.groupNavigation,
        label: t.nav.browse,
        icon: Compass,
        run: () => {
          onNavigate("browse");
          onClose();
        },
      },
      {
        id: "nav-coop",
        group: t.palette.groupNavigation,
        label: t.nav.coop,
        icon: Radio,
        run: () => {
          onNavigate("coop");
          onClose();
        },
      },
      {
        id: "nav-accounts",
        group: t.palette.groupNavigation,
        label: t.nav.accounts,
        icon: User,
        run: () => {
          onNavigate("accounts");
          onClose();
        },
      },
      {
        id: "nav-console",
        group: t.palette.groupNavigation,
        label: t.nav.console,
        icon: Terminal,
        run: () => {
          onNavigate("console");
          onClose();
        },
      },
      {
        id: "nav-settings",
        group: t.palette.groupNavigation,
        label: t.nav.settings,
        icon: SlidersHorizontal,
        run: () => {
          onNavigate("settings");
          onClose();
        },
      },
    ];

    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (e) =>
        e.label.toLowerCase().includes(q) ||
        (e.meta && e.meta.toLowerCase().includes(q))
    );
  }, [query, instances, t]);

  useEffect(() => {
    setCursor(0);
  }, [query]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setCursor((c) => Math.min(entries.length - 1, c + 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setCursor((c) => Math.max(0, c - 1));
      } else if (e.key === "Enter" && entries[cursor]) {
        e.preventDefault();
        entries[cursor].run();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [entries, cursor, onClose]);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-start justify-center pt-[14vh] px-6 animate-backdrop-in"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-[520px] rounded-[14px] bg-[#19191b] border border-[rgba(237,237,237,0.14)] overflow-hidden shadow-[0_16px_48px_rgba(0,0,0,0.55)] animate-modal-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-12 px-4 border-b border-[rgba(237,237,237,0.08)] flex items-center gap-2.5">
          <Search size={16} strokeWidth={1.5} className="text-[#85858b]" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.palette.placeholder}
            className="flex-1 bg-transparent text-[14px] text-[#ededed] placeholder:text-[#85858b] outline-none"
          />
          <kbd className="font-mono-num text-[11px] px-1.5 py-0.5 rounded-[4px] bg-[#232325] text-[#85858b]">
            Esc
          </kbd>
        </div>

        <div className="max-h-[340px] overflow-y-auto p-2 flex flex-col gap-0.5">
          {entries.length === 0 ? (
            <div className="py-8 text-center text-[13px] text-[#85858b]">
              {t.common.noResults}
            </div>
          ) : (
            entries.map((item, idx) => {
              const Icon = item.icon;
              const active = idx === cursor;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setCursor(idx)}
                  onClick={item.run}
                  className={`h-9 px-3 rounded-[8px] flex items-center justify-between gap-3 text-[13px] t-fast cursor-pointer ${
                    active ? "bg-[#232325] text-[#ededed]" : "text-[#a1a1a6]"
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span className="w-4 flex items-center justify-center shrink-0">
                      {Icon ? (
                        <Icon
                          size={15}
                          strokeWidth={1.5}
                          className={active ? "text-[#ededed]" : "text-[#85858b]"}
                        />
                      ) : (
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: item.dotColor }}
                        />
                      )}
                    </span>
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.meta && (
                    <span className="font-mono-num text-[11px] text-[#85858b] shrink-0">
                      {item.meta}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
