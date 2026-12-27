import { useLayoutEffect, useRef } from "react";
import type { LanguageCode, UpdateInfo } from "../types";
import { formatBytes, formatSpeed } from "../utils/format";
import { SlateMark } from "./SlateVisuals";
import { SlateSpinner } from "./SlateUI";

export type UpdateProgress = {
  stage: "prepare" | "download" | "verify" | "restart";
  bytes: number;
  total: number;
  speed: number;
};

const copy = {
  ru: ["Обновление Slate", "Подключаемся к GitHub", "Загружаем обновление", "Проверяем файл", "Перезапускаем Slate", "После проверки Slate перезапустится автоматически."],
  en: ["Slate update", "Connecting to GitHub", "Downloading update", "Verifying file", "Restarting Slate", "Slate will restart automatically after verification."],
  uk: ["Оновлення Slate", "Підключення до GitHub", "Завантаження оновлення", "Перевірка файлу", "Перезапуск Slate", "Після перевірки Slate перезапуститься автоматично."],
  de: ["Slate-Update", "Verbindung mit GitHub", "Update wird geladen", "Datei wird geprüft", "Slate startet neu", "Nach der Prüfung startet Slate automatisch neu."],
};

export function UpdateDialog({ lang, info, progress }: {
  lang: LanguageCode;
  info: UpdateInfo;
  progress: UpdateProgress;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const [title, prepare, download, verify, restart, hint] = copy[lang];
  const { bytes, total, speed, stage } = progress;
  const label = { prepare, download, verify, restart }[stage];
  const fraction = total > 0 ? Math.min(1, bytes / total) : 0;
  const percent = Math.floor(fraction * 100);
  return (
    <dialog ref={ref} aria-labelledby="update-heading" onCancel={e => e.preventDefault()}
      onKeyDown={e => e.stopPropagation()}
      className="m-auto w-[440px] p-6 rounded-[16px] border border-white/10 bg-[#19191b] text-[#ededed] backdrop:bg-black/65 animate-modal-in">
      <div className="flex items-center gap-3">
        <SlateMark size={36}/>
        <div>
          <h2 id="update-heading" className="text-[18px] font-medium">{title}</h2>
          <p className="mt-1 font-mono-num text-[12px] text-[#a1a1a6]">v{info.currentVersion} → v{info.latestVersion}</p>
        </div>
      </div>
      <div className="flex items-center gap-2 mt-7 text-[14px]">
        <SlateSpinner size={14}/><span role="status">{label}</span>
        <span className="ml-auto font-mono-num">{percent}%</span>
      </div>
      <div role="progressbar" aria-label={download} aria-valuenow={percent}
        className="mt-3 h-2 rounded-full bg-white/10 overflow-hidden">
        <div className="h-full origin-left rounded-full bg-[#4cc38a] transition-transform duration-100 ease-linear"
          style={{ transform: "scaleX(" + fraction + ")" }}/>
      </div>
      <div className="flex justify-between mt-2 text-[12px] font-mono-num text-[#a1a1a6]">
        <span>{formatBytes(bytes)} / {formatBytes(total)}</span>
        {stage === "download" && speed > 0 && <span>{formatSpeed(speed)}</span>}
      </div>
      <p className="mt-5 text-[13px] text-[#a1a1a6]">{hint}</p>
    </dialog>
  );
}
