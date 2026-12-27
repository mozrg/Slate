import {menu} from "./WorkspaceUI"
import React, { useState } from "react";
import {
  Check,
  ChevronDown,
  Compass,
  Layers,
  Plus,
  Radio,
  Search,
  SlidersHorizontal,
  Terminal,
  User,
} from "lucide-react";
import type { Instance, NavPage, PublicAccount } from "../types";
import type { LocaleStrings } from "../i18n";
import { PlayerHead, SlateMark } from "./SlateVisuals";
import { loaderDotColor } from "../utils/format";

interface SidebarProps {
  edit:(i:Instance)=>void; duplicate:(i:Instance)=>void; remove:(i:Instance)=>void;
  t: LocaleStrings;
  appVersion: string;
  activePage: NavPage;
  onNavigate: (page: NavPage, instanceId?:string) => void;
  instances: Instance[];
  activeInstanceId: string | null;
  onSelectInstance: (id: string) => void;
  accounts: PublicAccount[];
  activeAccount: PublicAccount | null;
  onSelectAccount: (id: string) => void;
  onOpenPalette: () => void;
  hasRunningInstance: boolean;
  coopActive: boolean;
  coopPeers: number;
  unreadErrors: number;
}

export const Sidebar: React.FC<SidebarProps> = ({
  t,edit,duplicate,remove,
  appVersion,
  activePage,
  onNavigate,
  instances,
  activeInstanceId,
  onSelectInstance,
  accounts,
  activeAccount,
  onSelectAccount,
  onOpenPalette,
  hasRunningInstance,
  coopActive,
  coopPeers,
  unreadErrors,
}) => {
  const accountPanel = React.useRef<HTMLDivElement>(null);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  React.useEffect(() => {
    if (!accountMenuOpen) return;
    const outside = (e: Event) => {
      if (accountPanel.current === e.target || !accountPanel.current?.contains(e.target as Node)) setAccountMenuOpen(false);
    };
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") setAccountMenuOpen(false); };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [accountMenuOpen]);

  const navItems: Array<{
    id: NavPage;
    label: string;
    icon: React.FC<{ size?: number; strokeWidth?: number; className?: string }>;
    meta?: React.ReactNode;
  }> = [
    {
      id: "instances",
      label: t.nav.instances,
      icon: Layers,
      meta:
        instances.length > 0 ? (
          <span className="font-mono-num text-[12px] text-[#85858b]">
            {instances.length}
          </span>
        ) : undefined,
    },
    {
      id: "browse",
      label: t.nav.browse,
      icon: Compass,
    },
    {
      id: "coop",
      label: t.nav.coop,
      icon: Radio,
      meta: coopActive ? (
        <span className="flex items-center gap-1.5 font-mono-num text-[11px] text-[#4cc38a]">
          <span className="w-2 h-2 rounded-full bg-[#4cc38a]" />
          {coopPeers > 0 ? coopPeers : ""}
        </span>
      ) : undefined,
    },
    {
      id: "accounts",
      label: t.nav.accounts,
      icon: User,
      meta:
        accounts.length > 0 ? (
          <span className="font-mono-num text-[12px] text-[#85858b]">
            {accounts.length}
          </span>
        ) : undefined,
    },
    {
      id: "console",
      label: t.nav.console,
      icon: Terminal,
      meta: hasRunningInstance ? (
        <span className="w-2 h-2 rounded-full bg-[#4cc38a]" />
      ) : unreadErrors > 0 ? (
        <span className="font-mono-num text-[12px] text-[#e5484d]">
          {unreadErrors}
        </span>
      ) : undefined,
    },
    {
      id: "settings",
      label: t.nav.settings,
      icon: SlidersHorizontal,
    },
  ];

  return (
    <aside id="slate-sidebar" className="w-[252px] shrink-0 bg-[#0f0f10] border-r border-[rgba(237,237,237,0.08)] flex flex-col select-none">
      {/* Brand header */}
      <div className="px-4 pt-4 pb-3 flex items-center justify-between">
        <div className="slate-brand flex items-center gap-2.5">
          <SlateMark size={20} />
          <span className="text-[16px] leading-none font-medium text-[#ededed]">
            Slate
          </span>
        </div>
        <span className="font-mono-num text-[11px] text-[#85858b]">
          {appVersion}
        </span>
      </div>

      {/* Quick command search trigger */}
      <div className="px-4 pb-2">
        <button
          type="button"
          onClick={onOpenPalette}
          className="w-full h-9 px-3 rounded-[8px] bg-[#19191b] border border-[rgba(237,237,237,0.08)] hover:border-[rgba(237,237,237,0.14)] flex items-center justify-between text-[13px] text-[#85858b] hover:text-[#a1a1a6] t-fast cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <Search size={15} strokeWidth={1.5} className="text-[#85858b]" />
            <span>{t.nav.searchShortcut}</span>
          </span>
          <span className="flex items-center gap-1">
            <kbd className="font-mono-num text-[11px] leading-4 px-1.5 py-0.5 rounded-[4px] bg-[#232325] text-[#85858b] border border-[rgba(237,237,237,0.08)]">
              Ctrl
            </kbd>
            <kbd className="font-mono-num text-[11px] leading-4 px-1.5 py-0.5 rounded-[4px] bg-[#232325] text-[#85858b] border border-[rgba(237,237,237,0.08)]">
              K
            </kbd>
          </span>
        </button>
      </div>

      {/* Scrollable navigation + pinned instances */}
      <div className="flex-1 overflow-y-auto px-3 pb-4">
        <div className="pt-5 pb-2 px-2 text-[12px] leading-4 text-[#85858b]">
          {t.nav.workspace}
        </div>
        <nav className="flex flex-col gap-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activePage === item.id;
            return (
              <button
                key={item.id} aria-current={isActive?"page":undefined}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`h-9 px-2.5 rounded-[8px] border flex items-center justify-between text-[14px] t-fast cursor-pointer ${
                  isActive
                    ? "surface-active text-[#ededed] font-medium"
                    : "border-transparent text-[#a1a1a6] hover:text-[#ededed] hover:bg-[#19191b]"
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <span className="w-4 flex items-center justify-center shrink-0">
                    <Icon
                      size={16}
                      strokeWidth={1.5}
                      className={isActive ? "text-[#ededed]" : "text-[#85858b]"}
                    />
                  </span>
                  <span className="truncate">{item.label}</span>
                </span>
                {item.meta}
              </button>
            );
          })}
        </nav>

        {/* Pinned / Quick instances */}
        {instances.length > 0 && (
          <>
            <div className="pt-6 pb-2 px-2 text-[12px] leading-4 text-[#85858b]">
              {t.nav.pinnedInstances}
            </div>
            <div className="flex flex-col gap-1">
              {instances.slice(0, 6).map((inst) => {
                const selected =
                  activePage === "instances" && inst.id === activeInstanceId;
                return (
                  <button
                    key={inst.id} onContextMenu={e=>menu(e,[["Изменить",()=>edit(inst)],[t.common.duplicate,()=>duplicate(inst)],[t.common.delete,()=>remove(inst),inst.isRunning]])}
                    type="button"
                    onClick={() => {
                      onSelectInstance(inst.id);
                      onNavigate("instances",inst.id);
                    }}
                    className={`h-8 px-2.5 rounded-[8px] border flex items-center justify-between gap-2 text-[13px] t-fast cursor-pointer ${
                      selected
                        ? "bg-[#19191b] border-[rgba(237,237,237,0.1)] text-[#ededed]"
                        : "border-transparent text-[#a1a1a6] hover:text-[#ededed] hover:bg-[#19191b]/70"
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span className="w-4 flex items-center justify-center shrink-0">
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{
                            backgroundColor: inst.isRunning
                              ? "#4cc38a"
                              : inst.accentColor || loaderDotColor(inst.loader),
                          }}
                        />
                      </span>
                      <span className="truncate">{inst.name}</span>
                    </span>
                    <span className="font-mono-num text-[11px] text-[#85858b] shrink-0">
                      {inst.mcVersion}
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Bottom account switcher */}
      <div ref={accountPanel} className="relative p-3 border-t border-[rgba(237,237,237,0.08)]">
        {accountMenuOpen && (
          <div className="absolute bottom-[68px] left-3 right-3 rounded-[12px] bg-[#19191b] border border-[rgba(237,237,237,0.12)] p-1.5 z-40 shadow-[0_12px_32px_rgba(0,0,0,0.5)] animate-popover-up">
            {accounts.map((acc) => {
              const isCurrent = acc.id === activeAccount?.id;
              return (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => {
                    onSelectAccount(acc.id);
                    setAccountMenuOpen(false);
                  }}
                  className="w-full h-9 px-2 rounded-[8px] flex items-center justify-between gap-2 hover:bg-[#232325] t-fast cursor-pointer"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <PlayerHead
                      username={acc.username}
                      skinUrl={acc.skinUrl}
                      skinDataUrl={acc.skinDataUrl}
                      size={22}
                    />
                    <span className="text-[13px] text-[#ededed] truncate">
                      {acc.username}
                    </span>
                  </span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    <span className="font-mono-num text-[11px] text-[#85858b]">
                      {acc.kind === "microsoft"
                        ? t.common.microsoft
                        : t.common.offline}
                    </span>
                    {isCurrent && (
                      <Check
                        size={14}
                        strokeWidth={1.5}
                        className="text-[#4cc38a]"
                      />
                    )}
                  </span>
                </button>
              );
            })}
            <div className="my-1 border-t border-[rgba(237,237,237,0.08)]" />
            <button
              type="button"
              onClick={() => {
                setAccountMenuOpen(false);
                onNavigate("accounts");
              }}
              className="w-full h-8 px-2 rounded-[8px] flex items-center gap-2 text-[13px] text-[#a1a1a6] hover:text-[#ededed] hover:bg-[#232325] t-fast cursor-pointer"
            >
              <Plus size={14} strokeWidth={1.5} />
              <span>{t.accounts.title}</span>
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            if (accounts.length === 0) {
              onNavigate("accounts");
            } else {
              setAccountMenuOpen((o) => !o);
            }
          }}
          className="w-full p-2 rounded-[10px] hover:bg-[#19191b] border border-transparent hover:border-[rgba(237,237,237,0.08)] flex items-center justify-between gap-2.5 t-fast cursor-pointer"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {activeAccount ? (
              <PlayerHead
                username={activeAccount.username}
                skinUrl={activeAccount.skinUrl}
                skinDataUrl={activeAccount.skinDataUrl}
                size={30}
              />
            ) : (
              <div className="w-[30px] h-[30px] rounded-[6px] bg-[#19191b] border border-[rgba(237,237,237,0.08)] flex items-center justify-center shrink-0">
                <User size={15} strokeWidth={1.5} className="text-[#85858b]" />
              </div>
            )}
            <div className="min-w-0 text-left">
              <div className="text-[13px] leading-4 font-medium text-[#ededed] truncate">
                {activeAccount
                  ? activeAccount.username
                  : t.accounts.noAccountTitle}
              </div>
              <div className="font-mono-num text-[11px] leading-4 text-[#85858b] truncate">
                {activeAccount
                  ? activeAccount.kind === "microsoft"
                    ? t.common.microsoft
                    : t.common.offline
                  : t.common.use}
              </div>
            </div>
          </div>
          <ChevronDown
            size={15}
            strokeWidth={1.5}
            className="text-[#85858b] shrink-0 t-fast"
            style={{
              transform: accountMenuOpen ? "rotate(180deg)" : "rotate(0deg)",
            }}
          />
        </button>
      </div>
    </aside>
  );
};
