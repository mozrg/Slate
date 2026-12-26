import type { ModLoader } from "../types";

export function formatDownloads(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function formatSpeed(bytesPerSec: number): string {
  if (bytesPerSec <= 0) return "0 MB/s";
  if (bytesPerSec >= 1024 * 1024) {
    return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`;
  }
  return `${(bytesPerSec / 1024).toFixed(0)} KB/s`;
}

export function formatPlaytime(secs: number, lang: string): string {
  if (secs < 60) {
    return lang === "en" ? "< 1m" : lang === "de" ? "< 1 Min." : "< 1 м";
  }
  const mins = Math.floor(secs / 60);
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours === 0) {
    return lang === "en" ? `${mins}m` : lang === "de" ? `${mins} Min.` : `${mins} м`;
  }
  if (lang === "en") return `${hours}h ${remMins}m`;
  if (lang === "de") return `${hours} Std. ${remMins} Min.`;
  return `${hours} ч ${remMins} м`;
}

export function formatShortDate(isoOrUnix: string | number | null, lang: string): string {
  if (!isoOrUnix) return "—";
  const date =
    typeof isoOrUnix === "number" ? new Date(isoOrUnix * 1000) : new Date(isoOrUnix);
  if (Number.isNaN(date.getTime())) return "—";
  const locale =
    lang === "ru" ? "ru-RU" : lang === "uk" ? "uk-UA" : lang === "de" ? "de-DE" : "en-US";
  return new Intl.DateTimeFormat(locale, {
    day: "2-digit",
    month: "short",
  }).format(date);
}

export function loaderDisplayName(loader: ModLoader): string {
  switch (loader) {
    case "vanilla":
      return "Vanilla";
    case "fabric":
      return "Fabric";
    case "quilt":
      return "Quilt";
    case "forge":
      return "Forge";
    case "neoforge":
      return "NeoForge";
  }
}

/** Toned semantic dots inside the graphite ramp */
export function loaderDotColor(loader: ModLoader): string {
  switch (loader) {
    case "fabric":
      return "#4cc38a";
    case "neoforge":
      return "#d98a5b";
    case "forge":
      return "#c8a962";
    case "quilt":
      return "#63b3b8";
    case "vanilla":
      return "#85858b";
  }
}
