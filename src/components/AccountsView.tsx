import React, { useState } from "react";
import {
  Download,
  Image as ImageIcon,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
  User,
} from "lucide-react";
import { api } from "../api";
import type { PublicAccount } from "../types";
import type { LocaleStrings } from "../i18n";
import { PlayerHead, SkinCharacterPreview } from "./SlateVisuals";
import { SlateSegmented, SlateSpinner } from "./SlateUI";

interface AccountsViewProps {
  t: LocaleStrings;
  accounts: PublicAccount[];
  activeAccount: PublicAccount | null;
  onRefresh: () => Promise<void>;
  onSelectAccount: (id: string) => void;
}

export const AccountsView: React.FC<AccountsViewProps> = ({
  t,
  accounts,
  activeAccount,
  onRefresh,
  onSelectAccount,
}) => {
  const [username, setUsername] = useState("");
  const [offlineError, setOfflineError] = useState<string | null>(null);
  const [addingOffline, setAddingOffline] = useState(false);

  const [msError, setMsError] = useState<string | null>(null);
  const [msLoading, setMsLoading] = useState(false);

  const [previewSide, setPreviewSide] = useState<"front" | "back">("front");
  const [nickSkin, setNickSkin] = useState("");
  const [skinBusy, setSkinBusy] = useState<string | null>(null);
  const [skinError, setSkinError] = useState<string | null>(null);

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

  const handleMicrosoftSignIn = async () => {
    setMsLoading(true);
    setMsError(null);
    try {
      await api.loginMicrosoftWebview();
      await onRefresh();
    } catch (err) {
      setMsError(String(err));
    } finally {
      setMsLoading(false);
    }
  };

  const handleUploadSkin = async () => {
    if (!activeAccount) return;
    setSkinError(null);
    try {
      const path = await api.pickPngFile();
      if (!path) return;
      setSkinBusy("skin");
      await api.setAccountSkinFile(
        activeAccount.id,
        path,
        activeAccount.skinModel === "slim" ? "slim" : "classic"
      );
      await onRefresh();
    } catch (err) {
      setSkinError(String(err));
    } finally {
      setSkinBusy(null);
    }
  };

  const handleFetchNickSkin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAccount || !nickSkin.trim()) return;
    setSkinError(null);
    setSkinBusy("nick");
    try {
      await api.setAccountSkinUsername(activeAccount.id, nickSkin.trim());
      setNickSkin("");
      await onRefresh();
    } catch (err) {
      setSkinError(String(err));
    } finally {
      setSkinBusy(null);
    }
  };

  const handleSkinModel = async (model: "classic" | "slim") => {
    if (!activeAccount) return;
    setSkinError(null);
    setSkinBusy("model");
    try {
      await api.setAccountSkinModel(activeAccount.id, model);
      await onRefresh();
    } catch (err) {
      setSkinError(String(err));
    } finally {
      setSkinBusy(null);
    }
  };

  const handleUploadCape = async () => {
    if (!activeAccount) return;
    setSkinError(null);
    try {
      const path = await api.pickPngFile();
      if (!path) return;
      setSkinBusy("cape");
      await api.setAccountCapeFile(activeAccount.id, path);
      setPreviewSide("back");
      await onRefresh();
    } catch (err) {
      setSkinError(String(err));
    } finally {
      setSkinBusy(null);
    }
  };

  const handleResetCosmetics = async () => {
    if (!activeAccount) return;
    setSkinError(null);
    setSkinBusy("reset");
    try {
      await api.clearAccountCosmetics(activeAccount.id, true, true);
      await onRefresh();
    } catch (err) {
      setSkinError(String(err));
    } finally {
      setSkinBusy(null);
    }
  };

  const handleRemove = async (id: string) => {
    await api.removeAccount(id);
    await onRefresh();
  };

  return (
    <div className="h-full overflow-y-auto px-8 py-6 animate-page-enter">
      <div className="max-w-[1080px] mx-auto flex flex-col gap-6 pb-8">
        <h1 className="text-[28px] leading-[1.15] font-medium text-[#ededed] tracking-[-0.015em]">
          {t.accounts.title}
        </h1>

        {/* Active Profile Spotlight + Skin & Cape Studio */}
        <section className="rounded-[16px] bg-[#19191b] border border-[rgba(237,237,237,0.08)] p-6">
          {activeAccount ? (
            <div className="grid grid-cols-1 lg:grid-cols-[220px_1fr] gap-6 items-start">
              {/* Live Full-Body Skin Preview */}
              <div className="flex flex-col items-center gap-3 p-4 rounded-[12px] bg-[#141415] border border-[rgba(237,237,237,0.08)]">
                <div className="w-full h-[188px] flex items-center justify-center">
                  <SkinCharacterPreview
                    username={activeAccount.username}
                    skinUrl={activeAccount.skinUrl}
                    skinDataUrl={activeAccount.skinDataUrl}
                    capeDataUrl={activeAccount.capeDataUrl}
                    model={activeAccount.skinModel}
                    view={previewSide}
                  />
                </div>
                <SlateSegmented<"front" | "back">
                  fullWidth
                  value={previewSide}
                  onChange={setPreviewSide}
                  options={[
                    { value: "front", label: t.accounts.frontView },
                    { value: "back", label: t.accounts.backView },
                  ]}
                />
              </div>

              {/* Account Header + Skin & Cape Controls */}
              <div className="flex flex-col gap-5 min-w-0">
                <div className="flex items-center gap-4 min-w-0">
                  <PlayerHead
                    username={activeAccount.username}
                    skinUrl={activeAccount.skinUrl}
                    skinDataUrl={activeAccount.skinDataUrl}
                    size={52}
                  />
                  <div className="min-w-0 flex flex-col gap-0.5">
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
                    <div className="font-mono-num text-[11.5px] text-[#85858b] truncate">
                      {t.accounts.uuidLabel}: {activeAccount.uuid}
                    </div>
                  </div>
                </div>

                {/* Skin Studio Controls */}
                <div className="pt-4 border-t border-[rgba(237,237,237,0.08)] flex flex-col gap-4">
                  <div className="flex items-start justify-between gap-4 flex-wrap">
                    <div>
                      <h2 className="text-[14px] font-medium text-[#ededed]">
                        {t.accounts.skinSection}
                      </h2>
                      <p className="text-[12px] text-[#85858b] mt-0.5">
                        {t.accounts.skinAppliedHint}
                      </p>
                    </div>
                    <SlateSegmented<"classic" | "slim">
                      value={
                        activeAccount.skinModel === "slim" ? "slim" : "classic"
                      }
                      onChange={handleSkinModel}
                      options={[
                        { value: "classic", label: t.accounts.modelClassic },
                        { value: "slim", label: t.accounts.modelSlim },
                      ]}
                    />
                  </div>

                  {/* Upload Skin / Upload Cape / Reset buttons */}
                  <div className="flex items-center flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={skinBusy !== null}
                      onClick={handleUploadSkin}
                      className="h-9 px-3.5 rounded-[8px] bg-[#ededed] hover:bg-white disabled:opacity-50 text-[#141415] text-[13px] font-medium flex items-center gap-2 t-fast active:scale-[0.97] cursor-pointer"
                    >
                      {skinBusy === "skin" ? (
                        <SlateSpinner size={13} className="text-[#141415]" />
                      ) : (
                        <Upload size={14} strokeWidth={1.75} />
                      )}
                      <span>{t.accounts.uploadSkinPng}</span>
                    </button>

                    <button
                      type="button"
                      disabled={skinBusy !== null}
                      onClick={handleUploadCape}
                      className="h-9 px-3.5 rounded-[8px] bg-[#232325] hover:bg-[#2a2a2d] disabled:opacity-50 border border-[rgba(237,237,237,0.1)] btn-secondary-highlight text-[13px] text-[#ededed] flex items-center gap-2 t-fast active:scale-[0.97] cursor-pointer"
                    >
                      {skinBusy === "cape" ? (
                        <SlateSpinner size={13} />
                      ) : (
                        <ImageIcon size={14} strokeWidth={1.5} className="text-[#a1a1a6]" />
                      )}
                      <span>{t.accounts.uploadCapePng}</span>
                    </button>

                    {(activeAccount.skinDataUrl || activeAccount.capeDataUrl) && (
                      <button
                        type="button"
                        disabled={skinBusy !== null}
                        onClick={handleResetCosmetics}
                        className="h-9 px-3 rounded-[8px] hover:bg-[#232325] text-[12px] text-[#85858b] hover:text-[#ededed] flex items-center gap-1.5 t-fast cursor-pointer"
                      >
                        <RotateCcw size={13} strokeWidth={1.5} />
                        <span>{t.accounts.resetSkin}</span>
                      </button>
                    )}
                  </div>

                  {/* Fetch skin by Minecraft nickname */}
                  <form
                    onSubmit={handleFetchNickSkin}
                    className="flex items-center gap-2 max-w-[440px]"
                  >
                    <input
                      type="text"
                      value={nickSkin}
                      onChange={(e) => setNickSkin(e.target.value)}
                      placeholder={t.accounts.nickSkinPlaceholder}
                      className="flex-1 h-9 px-3 rounded-[8px] bg-[#141415] border border-[rgba(237,237,237,0.1)] focus:border-[rgba(237,237,237,0.22)] text-[13px] text-[#ededed] placeholder:text-[#85858b] t-fast"
                    />
                    <button
                      type="submit"
                      disabled={skinBusy !== null || nickSkin.trim().length < 2}
                      className="h-9 px-3.5 rounded-[8px] bg-[#232325] hover:bg-[#2a2a2d] disabled:opacity-45 border border-[rgba(237,237,237,0.1)] text-[12px] font-medium text-[#ededed] flex items-center gap-1.5 t-fast active:scale-[0.97] cursor-pointer shrink-0"
                    >
                      {skinBusy === "nick" ? (
                        <SlateSpinner size={13} />
                      ) : (
                        <Download size={13} strokeWidth={1.5} />
                      )}
                      <span>{t.accounts.applyNickSkin}</span>
                    </button>
                  </form>

                  {skinError && (
                    <div className="text-[12px] text-[#e5484d]">{skinError}</div>
                  )}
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

            <form
              onSubmit={handleAddOffline}
              className="flex flex-col gap-3 mt-auto"
            >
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
                  <ShieldCheck
                    size={15}
                    strokeWidth={1.5}
                    className="text-[#a1a1a6]"
                  />
                )}
                <span>
                  {msLoading ? t.common.loading : t.accounts.signInMicrosoft}
                </span>
              </button>
            </div>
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
                        skinDataUrl={acc.skinDataUrl}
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
