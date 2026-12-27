import {invoke} from "@tauri-apps/api/core";
import { ThemeOptions } from "./Personalize";
import { useEffect, useState } from "react";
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
const defaults = { theme: "Graphite" as keyof typeof palettes, accent: accents[0], width: 252, strength:1, motion: true, radius: 14 };
function readAppearance() {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "null");
    if (value && Object.hasOwn(palettes, value.theme) && /^#[0-9a-f]{6}$/i.test(value.accent)
      && value.width >= 212 && value.width <= 280 && value.radius >= 0 && value.radius <= 24
      && typeof value.motion === "boolean") return {...defaults,...value} as typeof defaults;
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
  root.dataset.strength=String(value.strength);root.style.setProperty("--motion-scale",String(value.strength));
  root.dataset.motion = value.motion ? "on" : "off";
}

export function SidebarGrip(){
  const move=(width:number)=>{
    const prefs={...readAppearance(),width:Math.max(212,Math.min(280,Math.round(width)))}
    applyAppearance(prefs);localStorage.setItem(key,JSON.stringify(prefs));window.dispatchEvent(new Event("sidebar-resize"))
  }
  return <div role="separator" aria-orientation="vertical" aria-label="Ширина боковой панели" tabIndex={0}
    className="relative -mx-1 w-2 z-20 touch-none shrink-0 cursor-col-resize hover:bg-white/10"
    onDoubleClick={()=>move(252)}
    onPointerDown={e=>e.currentTarget.setPointerCapture(e.pointerId)}
    onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))move(e.clientX)}}
    onKeyDown={e=>{if(["ArrowLeft","ArrowRight"].includes(e.key))move(readAppearance().width+(e.key==="ArrowLeft"?-4:4))}}/>
}
export function Appearance({ lang }: { lang: LanguageCode }) {
  const [savingPresence, setSavingPresence] = useState(false);
  const [presence,setPresence]=useState<{available:boolean,enabled:boolean}>();
  useEffect(()=>{invoke<{available:boolean,enabled:boolean}>("discord").then(setPresence).catch(()=>{})},[]);
  const [expanded, setExpanded] = useState(false);
  const [prefs, setPrefs] = useState(readAppearance);
  useEffect(()=>{const update=()=>setPrefs(readAppearance());window.addEventListener("sidebar-resize",update);return ()=>window.removeEventListener("sidebar-resize",update)},[]);
  const [title, theme, accent, width, motion, reset, radius] = names[lang];
  const rgb = [1,3,5].map(i => parseInt(prefs.accent.slice(i, i+2),16));
  const colorAt = (index: number, value: number) => "#" + rgb.map((v,i) =>
    (index === i ? Math.min(255, Math.max(0, Math.round(value))) : v).toString(16).padStart(2,"0")).join("");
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
          onClick={() => change({ accent: color })} style={{ background: color, width: 28, height: 28 }}
          className="accent-swatch grid place-items-center text-black">
          {prefs.accent === color && <Check size={16}/>}
        </button>)}
        <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
          className="flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 font-mono hover:bg-white/10 cursor-pointer">
          <span className="size-4 rounded-full border border-white/20" style={{background:prefs.accent}}/> RGB
        </button>
      </div>
      {expanded && <div className="animate-page-enter flex items-center gap-6 bg-black/20 rounded-xl border border-white/10 p-4" onKeyDown={e=>{if(e.key==="Escape")setExpanded(false)}}>
        <div className="grid gap-2 justify-items-center">
          <div className="h-14 w-24 rounded-lg border border-white/15" style={{background:prefs.accent}}/>
          <input aria-label="HEX" key={prefs.accent} defaultValue={prefs.accent} maxLength={7}
            className="w-24 rounded-md text-center font-mono uppercase bg-white/5 py-1"
            onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur()}}
            onBlur={e=>{const hex=e.target.value.replace(/^#/,""); if(/^[0-9a-f]{6}$/i.test(hex))change({accent:"#"+hex.toLowerCase()}); else e.target.value=prefs.accent}}/>
        </div>
        <div className="flex-1 space-y-3">{rgb.map((v,i)=><div key={i} className="flex items-center gap-3 font-mono">
          {"RGB"[i]}
          <input type="range" min={0} max={255} aria-label={"RGB"[i]} value={v}
            className="flex-1 h-2 rounded-full appearance-none cursor-pointer accent-white"
            style={{background:"linear-gradient(90deg,"+colorAt(i,0)+","+colorAt(i,255)+")"}}
            onChange={e=>change({accent:colorAt(i,+e.target.value)})}/>
          <input type="number" min={0} max={255} aria-label={"RGB " + "RGB"[i]} value={v}
            className="w-16 rounded-md bg-white/5 py-1 text-center"
            onChange={e=>change({accent:colorAt(i,+e.target.value)})}/>
        </div>)}</div>
      </div>}
      <div className="grid grid-cols-2 gap-8">
        <div>{width} · {prefs.width} px<SlateSlider min={212} max={280} step={4} value={prefs.width} onChange={width => change({width})}/></div>
        <div>{radius} · {prefs.radius} px<SlateSlider min={0} max={24} step={2} value={prefs.radius} onChange={radius => change({radius})}/></div>
      </div>
      {prefs.motion&&<div>{motion} · {Math.round(prefs.strength*100)}%<SlateSlider min={25} max={150} step={25} value={prefs.strength*100} onChange={v=>change({strength:v/100})}/></div>}
      <div className="flex items-center justify-between">{motion}<SlateSwitch checked={prefs.motion} ariaLabel={motion} onChange={motion => change({motion})}/></div>
      {presence?.available&&<div className="flex items-center justify-between">Discord · показывать сборку и время игры
        <SlateSwitch checked={presence.enabled} ariaLabel="Discord" disabled={savingPresence} onChange={enabled => {
          setSavingPresence(true);
          setPresence({ ...presence, enabled });
          invoke<{available:boolean,enabled:boolean}>("discord", { enabled })
            .then(setPresence)
            .catch(() => setPresence(presence))
            .finally(() => setSavingPresence(false));
        }}/></div>}
      <ThemeOptions/>
    </section>
  );
}
