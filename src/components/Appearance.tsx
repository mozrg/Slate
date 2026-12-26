import { useState } from "react";
import type { LanguageCode } from "../types";
import { SlateSwitch, SlateSlider } from "./SlateUI";
import { Check, RotateCcw } from "lucide-react";

const palettes = {
  Graphite: ["#0f0f10", "#141415", "#19191b", "#232325", "#2a2a2d"],
  Midnight: ["#090f1d", "#101827", "#172135", "#20314c", "#293e5f"],
  Forest: ["#0a1512", "#101d19", "#182923", "#203930", "#294539"],
  Plum: ["#18111f", "#21182b", "#2a2036", "#382948", "#483559"],
  OLED: ["#000000", "#050505", "#101010", "#1a1a1a", "#252525"],
};
const accents = ["#4cc38a", "#75baff", "#bfa0ff", "#ff96b5", "#ffb56d", "#f7de77"];
const names = {
  ru: ["Оформление", "Тема", "Акцент", "Ширина боковой панели", "Анимации", "Сбросить", "Скругление карточек"],
  en: ["Appearance", "Theme", "Accent", "Sidebar width", "Animations", "Reset", "Card radius"],
  uk: ["Оформлення", "Тема", "Акцент", "Ширина бічної панелі", "Анімації", "Скинути", "Радіус кутів"],
  de: ["Design", "Farbschema", "Akzent", "Seitenleiste", "Animationen", "Zurücksetzen", "Eckenradius"],
};
export const appearanceLabel = (lang: LanguageCode) => names[lang][0];
const key = "slate.appearance.v1";
const defaults = { theme: "Graphite" as keyof typeof palettes, accent: accents[0], width: 252, motion: true, radius: 14 };
function readAppearance() {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "null");
    if (value && Object.hasOwn(palettes, value.theme) && /^#[0-9a-f]{6}$/i.test(value.accent)
      && value.width >= 212 && value.width <= 280 && value.radius >= 0 && value.radius <= 24
      && typeof value.motion === "boolean") return value as typeof defaults;
  } catch { /* Invalid preferences fall back to Slate defaults. */ }
  return defaults;
}

export function applyAppearance(value = readAppearance()) {
  const root = document.documentElement;
  const colors = palettes[value.theme];
  ["sidebar", "page", "card", "raised", "raised-hover"].forEach((part, i) =>
    root.style.setProperty("--bg-" + part, colors[i]));
  root.style.setProperty("--accent", value.accent);
  root.style.setProperty("--sidebar-width", value.width + "px");
  root.style.setProperty("--card-radius", value.radius + "px");
  root.dataset.motion = value.motion ? "on" : "off";
}

export function Appearance({ lang }: { lang: LanguageCode }) {
  const [prefs, setPrefs] = useState(readAppearance);
  const [title, theme, accent, width, motion, reset, radius] = names[lang];
  function change(patch: Partial<typeof defaults>) {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    applyAppearance(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* Keep the session theme. */ }
  }
  return (
    <section className="rounded-[14px] bg-[#19191b] border border-white/10 p-5 space-y-5 text-[13px]">
      <div className="flex items-center justify-between">
        <h2 className="font-medium text-[16px]">{title}</h2>
        <button onClick={() => change(defaults)} className="flex items-center gap-2 text-[#a1a1a6] hover:text-white cursor-pointer"><RotateCcw size={14}/>{reset}</button>
      </div>
      <fieldset>
        <legend className="mb-2 text-[#a1a1a6]">{theme}</legend>
        <div className="grid grid-cols-5 gap-2">
          {Object.entries(palettes).map(([name, colors]) => (
            <button key={name} onClick={() => change({ theme: name as keyof typeof palettes })}
              aria-pressed={name === prefs.theme}
              className="cursor-pointer rounded-xl border border-white/10 p-2 text-left hover:border-white/30 aria-pressed:border-[var(--accent)]">
              <div className="flex h-14 rounded-lg overflow-hidden mb-2" style={{ background: colors[1] }}>
                <div className="w-1/4 p-1.5" style={{ background: colors[0] }}><div className="h-1 rounded bg-[var(--accent)]"/></div>
                <div className="flex-1 m-2 rounded p-2" style={{ background: colors[3] }}>
                  <div className="h-1 bg-white/70 rounded w-3/4"/><div className="h-1 bg-white/30 rounded w-1/2 mt-2"/>
                </div>
              </div>
              {name}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="flex gap-3 items-center">
        <span className="mr-auto">{accent}</span>
        {accents.map(color => <button key={color} aria-label={accent + " " + color} aria-pressed={prefs.accent === color}
          onClick={() => change({ accent: color })} style={{ background: color }}
          className="size-7 rounded-full grid place-items-center text-black cursor-pointer">
          {prefs.accent === color && <Check size={16}/>}
        </button>)}
        <input aria-label={accent} type="color" className="size-8 cursor-pointer" value={prefs.accent} onChange={e => change({ accent: e.target.value })}/>
      </div>
      <div className="grid grid-cols-2 gap-8">
        <div>{width} · {prefs.width} px<SlateSlider min={212} max={280} step={4} value={prefs.width} onChange={width => change({width})}/></div>
        <div>{radius} · {prefs.radius} px<SlateSlider min={0} max={24} step={2} value={prefs.radius} onChange={radius => change({radius})}/></div>
      </div>
      <div className="flex items-center justify-between">{motion}<SlateSwitch checked={prefs.motion} ariaLabel={motion} onChange={motion => change({motion})}/></div>
    </section>
  );
}
