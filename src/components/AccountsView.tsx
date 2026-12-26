import React, { useEffect, useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  Plus,
  ShieldCheck,
  Trash2,
  User,
} from "lucide-react";
import { api } from "../api";
import type { DeviceCodePrompt, PublicAccount } from "../types";
import type { LocaleStrings } from "../i18n";
import { PlayerHead } from "./SlateVisuals";
import { SlateSpinner } from "./SlateUI";

interface AccountsViewProps {
  t: LocaleStrings;
  accounts: PublicAccount[];
  activeAccount: PublicAccount | null;
  hasCustomAzureClientId: boolean;
  onRefresh: () => Promise<void>;
  onSelectAccount: (id: string) => void;
}

export const AccountsView: React.FC<AccountsViewProps> = ({
  t,
  accounts,
  activeAccount,
  hasCustomAzureClientId,
  onRefresh,
  onSelectAccount,
}) => {
  const [username, setUsername] = useState("");
  const [offlineError, setOfflineError] = useState<string | null>(null);
  const [addingOffline, setAddingOffline] = useState(false);

  const [devicePrompt, setDevicePrompt] = useState<DeviceCodePrompt | null>(null);
  const [msError, setMsError] = useState<string | null>(null);
  const [msLoading, setMsLoading] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  // Poll custom Azure device code flow if active
  useEffect(() => {
    if (!devicePrompt) return;
    let cancelled = false;
    const intervalMs = Math.max(3000, devicePrompt.interval * 1000);

    const timer = setInterval(async () => {
      if (cancelled) return;
      try {
        const account = await api.pollMicrosoftLogin(devicePrompt.deviceCode);
        if (account && !cancelled) {
          setDevicePrompt(null);
          await onRefresh();
        }
      } catch (err) {
        if (!cancelled) {
          setMsError(String(err));
          setDevicePrompt(null);
        }
      }
    }, intervalMs);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [devicePrompt?.deviceCode]);

  const handleAddOffline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim()) return;
    setAddingOffline(true);
    setOfflineError(null);
    try {
      await api.addOfflineAccount(username.trim());
      setUsername("");
      await onRefresh();
    } catch (err) {
      setOfflineError(String(err));
    } finally {
      setAddingOffline(false);
    }
  };

  // Direct official Microsoft WebView sign-in inside Slate (zero Prism/third-party branding)
  const handleMicrosoftSignIn = async () => {
    setMsLoading(true);
    setMsError(null);
    try {
      if (hasCustomAzureClientId) {
        const prompt = await api.startMicrosoftLogin();
        setDevicePrompt(prompt);
      } else {
        await api.loginMicrosoftWebview();
        await onRefresh();
      }
    } catch (err) {
      setMsError(String(err));
    } finally {
      setMsLoading(false);
    }
  };

  const handleCopyCode = () => {
    if (!devicePrompt) return;
    navigator.clipboard.writeText(devicePrompt.userCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const handleRemove = async (id: string) => {
    await api.removeAccount(id);
    await onRefresh();
  };

  return (
    <div className="h-full overflow-y-auto px-8 py-6 animate-page-enter">
      <div className="max-w-[1040px] mx-auto flex flex-col gap-6">
        <h1 className="text-[28px] leading-[1.15] font-medium text-[#ededed] tracking-[-0.015em]">
          {t.accounts.title}
        </h1>

        {/* Active Profile Spotlight */}
        <section className="rounded-[16px] bg-[#19191b] border border-[rgba(237,237,237,0.08)] p-6 flex items-center justify-between gap-6">
          {activeAccount ? (
            <div className="flex items-center gap-5 min-w-0">
              <PlayerHead
                username={activeAccount.username}
                skinUrl={activeAccount.skinUrl}
                size={60}
              />
              <div className="min-w-0 flex flex-col gap-1">
                <div className="flex items-center gap-2 text-[12px] text-[#85858b]">
                  <span>{t.accounts.activeAccount}</span>
                  <span>·</span>
                  <span className="font-mono-num text-[#4cc38a]">
                    {activeAccount.kind === "microsoft"
                      ? t.common.microsoft
                      : t.common.offline}
                  </span>
                </div>
                <div className="text-[22px] leading-7 font-medium text-[#ededed] truncate">
                  {activeAccount.username}
                </div>
                <div className="font-mono-num text-[12px] text-[#85858b] truncate">
                  {t.accounts.uuidLabel}: {activeAccount.uuid}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-[10px] bg-[#232325] border border-[rgba(237,237,237,0.08)] flex items-center justify-center text-[#85858b]">
                <User size={22} strokeWidth={1.5} />
              </div>
              <div>
                <div className="text-[16px] font-medium text-[#ededed]">
                  {t.accounts.noAccountTitle}
                </div>
                <div className="text-[13px] text-[#a1a1a6] mt-0.5">
                  {t.accounts.noAccountHint}
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Add Account Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Offline Account */}
          <div className="rounded-[14px] bg-[#19191b] border border-[rgba(237,237,237,0.08)] p-5 flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <h2 className="text-[15px] font-medium text-[#ededed]">
                {t.accounts.offlineSection}
              </h2>
              <p className="text-[13px] text-[#a1a1a6] leading-5">
                {t.accounts.offlineHint}
              </p>
            </div>

            <form onSubmit={handleAddOffline} className="flex flex-col gap-3 mt-auto">
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={t.accounts.usernamePlaceholder}
                maxLength={24}
                className="h-9 px-3 rounded-[8px] bg-[#141415] border border-[rgba(237,237,237,0.1)] focus:border-[rgba(237,237,237,0.22)] text-[14px] text-[#ededed] placeholder:text-[#85858b] t-fast"
              />
              {offlineError && (
                <div className="text-[12px] text-[#e5484d]">{offlineError}</div>
              )}
              <button
                type="submit"
                disabled={addingOffline || username.trim().length < 2}
                className="h-9 px-4 rounded-[8px] bg-[#ededed] hover:bg-white disabled:opacity-45 text-[#141415] text-[13px] font-medium flex items-center justify-center gap-2 t-fast active:scale-[0.97] cursor-pointer"
              >
                {addingOffline ? (
                  <SlateSpinner size={14} className="text-[#141415]" />
                ) : (
                  <Plus size={15} strokeWidth={1.75} />
                )}
                <span>{t.accounts.addOffline}</span>
              </button>
            </form>
          </div>

          {/* Direct Microsoft Sign-In */}
          <div className="rounded-[14px] bg-[#19191b] border border-[rgba(237,237,237,0.08)] p-5 flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <h2 className="text-[15px] font-medium text-[#ededed]">
                {t.accounts.microsoftSection}
              </h2>
              <p className="text-[13px] text-[#a1a1a6] leading-5">
                {t.accounts.microsoftHint}
              </p>
            </div>

            {devicePrompt ? (
              <div className="rounded-[10px] bg-[#141415] border border-[rgba(237,237,237,0.1)] p-4 flex flex-col gap-3 animate-slate-enter">
                <span className="text-[12px] text-[#a1a1a6]">
                  {t.accounts.deviceCodeStep}
                </span>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-num text-[22px] tracking-[0.12em] font-medium text-[#ededed]">
                    {devicePrompt.userCode}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="h-8 px-2.5 rounded-[6px] bg-[#232325] hover:bg-[#2a2a2d] text-[12px] text-[#ededed] flex items-center gap-1.5 t-fast cursor-pointer"
                  >
                    {copiedCode ? (
                      <Check size={13} strokeWidth={1.5} className="text-[#4cc38a]" />
                    ) : (
                      <Copy size={13} strokeWidth={1.5} />
                    )}
                    <span>{copiedCode ? t.common.copied : t.common.copy}</span>
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => api.openExternal(devicePrompt.verificationUri)}
                    className="h-8 px-3 rounded-[8px] bg-[#ededed] hover:bg-white text-[#141415] text-[12px] font-medium flex items-center gap-1.5 t-fast cursor-pointer"
                  >
                    <ExternalLink size={13} strokeWidth={1.5} />
                    <span>{t.accounts.openLink}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDevicePrompt(null)}
                    className="text-[12px] text-[#85858b] hover:text-[#ededed] cursor-pointer"
                  >
                    {t.common.cancel}
                  </button>
                </div>
                <div className="text-[11px] font-mono-num text-[#85858b] flex items-center gap-2">
                  <SlateSpinner size={12} />
                  <span>{t.accounts.waitingApproval}</span>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-3 mt-auto">
                {msError && (
                  <div className="text-[12px] text-[#e5484d]">{msError}</div>
                )}
                <button
                  type="button"
                  disabled={msLoading}
                  onClick={handleMicrosoftSignIn}
                  className="h-9 px-4 rounded-[8px] bg-[#232325] hover:bg-[#2a2a2d] disabled:opacity-55 border border-[rgba(237,237,237,0.1)] btn-secondary-highlight text-[13px] font-medium text-[#ededed] flex items-center justify-center gap-2 t-fast active:scale-[0.97] cursor-pointer"
                >
                  {msLoading ? (
                    <SlateSpinner size={14} className="text-[#ededed]" />
                  ) : (
                    <ShieldCheck size={15} strokeWidth={1.5} className="text-[#a1a1a6]" />
                  )}
                  <span>
                    {msLoading ? t.common.loading : t.accounts.signInMicrosoft}
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Saved Profiles List */}
        {accounts.length > 0 && (
          <section className="rounded-[14px] bg-[#19191b] border border-[rgba(237,237,237,0.08)] p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[14px] font-medium text-[#ededed]">
                {t.accounts.savedAccounts}
              </h2>
              <span className="font-mono-num text-[12px] text-[#85858b]">
                {accounts.length}
              </span>
            </div>

            <div className="flex flex-col gap-1.5">
              {accounts.map((acc, idx) => {
                const isActive = acc.id === activeAccount?.id;
                return (
                  <div
                    key={acc.id}
                    style={{ "--stagger-i": idx } as React.CSSProperties}
                    className={`h-14 px-3.5 rounded-[10px] border flex items-center justify-between gap-4 t-fast animate-stagger ${
                      isActive
                        ? "surface-active"
                        : "border-transparent hover:bg-[#232325]/60"
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <PlayerHead
                        username={acc.username}
                        skinUrl={acc.skinUrl}
                        size={32}
                      />
                      <div className="min-w-0">
                        <div className="text-[14px] font-medium text-[#ededed] truncate">
                          {acc.username}
                        </div>
                        <div className="font-mono-num text-[11px] text-[#85858b] truncate">
                          {acc.kind === "microsoft"
                            ? t.common.microsoft
                            : t.common.offline}{" "}
                          · {acc.uuid}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {isActive ? (
                        <span className="text-[12px] font-mono-num text-[#4cc38a] px-2">
                          {t.common.active}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onSelectAccount(acc.id)}
                          className="h-8 px-3 rounded-[6px] bg-[#232325] hover:bg-[#2a2a2d] text-[12px] text-[#ededed] t-fast active:scale-[0.97] cursor-pointer"
                        >
                          {t.common.use}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleRemove(acc.id)}
                        aria-label={t.common.delete}
                        className="w-8 h-8 rounded-[6px] hover:bg-[#e5484d]/15 flex items-center justify-center text-[#85858b] hover:text-[#e5484d] t-fast active:scale-[0.94] cursor-pointer"
                      >
                        <Trash2 size={14} strokeWidth={1.5} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
