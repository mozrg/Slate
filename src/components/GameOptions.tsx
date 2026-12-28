import { Language, translate, useText } from "../translate";
import React, { useContext, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "../api";
import type { Instance } from "../types";
import { gameSettings, keyboard, type spec, type Values, type Profile } from "../gameOptions";
import { SlateCheckbox, SlateSelect, SlateSlider, SlateSwitch } from "./SlateUI";
import { askConfirm } from "./Dialog";

function Binding({ value, change }: { value: string; change: (v: string) => void }) {
  const tr = useText();
  const [listening, setListening] = useState(false);
  const assign = (v: string) => {
    change(v);
    setListening(false);
  };
  const mouse = ["left", "middle", "right", "4", "5"];
  const label =
    value === "key.keyboard.unknown"
      ? tr("Не назначено")
      : value
          .replace("key.keyboard.", "")
          .replace("key.mouse.", tr("Мышь · "))
          .replaceAll(".", " ")
          .toUpperCase();
  return (
    <button
      className="ui-btn max-w-full truncate"
      type="button"
      onClick={() => {
        if (listening) assign("key.mouse.left");
        else setListening(true);
      }}
      onBlur={() => setListening(false)}
      onContextMenu={(e) => e.preventDefault()}
      onMouseDown={(e) => {
        if (!listening || e.button === 0) return;
        e.preventDefault();
        assign("key.mouse." + (mouse[e.button] ?? String(e.button + 1)));
      }}
      onKeyDown={(e) => {
        if (!listening) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.code === "Escape") setListening(false);
        else if (e.code === "Backspace") assign("key.keyboard.unknown");
        else if (e.code) assign(keyboard(e.code));
      }}
    >
      {listening ? tr("Нажмите клавишу…") : label}
    </button>
  );
}

function Editor({ id, item, value, change }: { item: ReturnType<typeof spec>; id: string; value: string; change: (v: string) => void }) {
  const { label, range, choices } = item;
  if (id.startsWith("key_") && value.startsWith("key.")) return <Binding value={value} change={change} />;
  if (choices && Object.hasOwn(choices, value))
    return (
      <SlateSelect
        size="sm"
        className="w-full"
        value={value}
        onChange={change}
        options={Object.entries(choices).map(([v, l]) => ({ value: v, label: l }))}
      />
    );
  if (value === "true" || value === "false")
    return <SlateSwitch ariaLabel={label} checked={value === "true"} onChange={(v) => change(String(v))} />;
  if (range && Number.isFinite(Number(value))) {
    const [min, max, step, mult = 1, offset = 0] = range;
    const displayed = Number((Number(value) * mult + offset).toFixed(2));
    return (
      <div className="flex items-center gap-3 w-full">
        <div className="flex-1">
          <SlateSlider
            min={min}
            max={max}
            step={step}
            value={displayed}
            onChange={(v) => change(String(Number(((v - offset) / mult).toFixed(6))))}
          />
        </div>
        <span className="w-12 text-right font-mono-num">
          {displayed}
          {id === "fov" ? "°" : mult >= 100 ? "%" : ""}
        </span>
      </div>
    );
  }
  return (
    <input className="ui-input" aria-label={label} value={value} onChange={(e) => change(e.target.value)} />
  );
}

const empty: Profile = { current: false, future: false, values: {} };
export function GameOptions({ instances }: { instances: Instance[] }) {
  const tr = useText();
  const { groups, settings, spec } = useMemo(() => gameSettings(tr), [tr]);
  const lang = useContext(Language);
  const [profile, set] = useState<Profile>(empty);
  const [base, setBase] = useState<Values>({});
  const [source, pick] = useState(instances.find((i) => i.lastPlayed)?.id ?? instances[0]?.id ?? "");
  const [group, select] = useState(0);
  const [query, search] = useState("");
  const [busy, wait] = useState(isTauri());
  const [message, tell] = useState("");
  const [dirty, mark] = useState(false);
  const [only, filter] = useState(false);
  useEffect(() => {
    if (!isTauri()) return;
    invoke<Profile>("game_options", { action: "get" })
      .then(set)
      .catch((e) => tell(translate(lang, String(e))))
      .finally(() => wait(false));
  }, []);
  const values = profile.values;
  const update = (patch: Partial<Profile>) => {
    set((p) => ({ ...p, ...patch }));
    mark(true);
    tell("");
  };
  const all = [...new Set([...Object.keys(settings), ...Object.keys(base), ...Object.keys(values)])];
  const visible = all.filter((id) => {
    if (only && !Object.hasOwn(values, id)) return false;
    const item = spec(id);
    return query.trim()
      ? (item.label + " " + id).toLowerCase().includes(query.trim().toLowerCase())
      : item.group === group;
  });
  async function run(action: string) {
    wait(true);
    tell("");
    try {
      if (action === "source") {
        const data = await invoke<Values>("game_options", { action, instanceId: source });
        setBase(data);
        tell(
          tr("Загружено параметров из сборки — ") +
            Object.keys(data).length +
            tr(". Отметьте нужные или выберите все."),
        );
        filter(false);
        return;
      }
      if (
        action === "restore" &&
        !(await askConfirm(
          tr("Выключить общий профиль и вернуть прежние значения изменённых параметров во всех сборках?"),
          tr("Восстановить"),
        ))
      )
        return;
      for (const id of ["resourcePacks", "incompatibleResourcePacks"]) {
        if (action === "save" && Object.hasOwn(values, id)) {
          let valid = false;
          try {
            const items = JSON.parse(values[id]);
            valid = Array.isArray(items) && items.every((v) => typeof v === "string");
          } catch {}
          if (!valid) throw Error(tr("Проверьте список ресурспаков. Нужен JSON-массив строк."));
        }
      }
      const result = await invoke<{ profile: Profile; count: number; skipped: string[] }>("game_options", {
        action,
        profile,
      });
      set(result.profile);
      mark(false);
      tell(
        (action === "save"
          ? tr("Профиль сохранён. Обновлено сборок — ")
          : tr("Настройки восстановлены в сборках — ")) +
          result.count +
          (result.skipped.length
            ? tr(". Пропущены ") +
              result.skipped.map(row => row.replace(/(занята|запущена)$/, reason => translate(lang, reason))).join(", ") +
              (action === "restore"
                ? tr(". Закройте игру и повторите восстановление.")
                : tr(". Профиль применится при запуске."))
            : ""),
      );
    } catch (e) {
      tell(translate(lang, String(e)));
    } finally {
      wait(false);
    }
  }
  return (
    <div className="space-y-4 text-[13px] text-[#ededed]">
      <section className="ui-card space-y-3">
        <div className="flex flex-wrap gap-3 items-center">
          <h2 className="text-[16px] font-medium mr-auto">{tr("Общие настройки Minecraft")}</h2>
          <button disabled={busy} className="ui-btn" onClick={() => run("restore")}>
            {tr("Восстановить прежние")}
          </button>
          <button disabled={busy || !dirty} className="ui-btn-primary" onClick={() => run("save")}>
            {tr("Сохранить профиль")}
          </button>
        </div>
        <div className="flex items-center gap-x-6 gap-y-2 flex-wrap">
          <SlateCheckbox
            label={tr("Все текущие сборки")}
            checked={profile.current}
            onChange={(current) => update({ current })}
            disabled={busy}
          />
          <SlateCheckbox
            label={tr("Новые и импортированные")}
            checked={profile.future}
            onChange={(future) => update({ future })}
            disabled={busy}
          />
        </div>
        <p className="text-white/55">
          {tr("Отмеченные параметры применяются при сохранении и перед запуском. Остальные остаются индивидуальными. Снятие галочки прекращает синхронизацию.")}
        </p>
        {!profile.current && !profile.future && Object.keys(values).length > 0 && (
          <p className="text-amber-200">{tr("Профиль пока не применяется. Выберите текущие или новые сборки.")}</p>
        )}
        {instances.length > 0 && (
          <div className="flex items-center flex-wrap gap-2">
            <SlateSelect
              value={source}
              options={instances.map((i) => ({ value: i.id, label: i.name, meta: i.mcVersion }))}
              onChange={(v) => {
                pick(v);
                setBase({});
              }}
              className="min-w-40 flex-1"
              disabled={busy}
            />
            <button className="ui-btn" disabled={busy || !source} onClick={() => run("source")}>
              {tr("Загрузить из сборки")}
            </button>
            {!!Object.keys(base).length && (
              <button
                className="ui-btn"
                disabled={busy}
                onClick={() => update({ values: { ...values, ...base } })}
              >
                {tr("Выбрать все из сборки")}
              </button>
            )}
          </div>
        )}
        {message && (
          <p role="status" className="text-white/80 break-words">
            {message}
          </p>
        )}
      </section>
      <section className="ui-card space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <input
            className="ui-input flex-1 min-w-40"
            value={query}
            onChange={(e) => search(e.target.value)}
            placeholder={tr("Найти настройку или клавишу")}
          />
          <SlateCheckbox
            label={tr("Только общие · ") + Object.keys(values).length}
            checked={only}
            onChange={filter}
          />
        </div>
        <nav className="flex flex-wrap gap-1">
          {groups.map((label, i) => (
            <button
              key={i}
              aria-pressed={!query && group === i}
              onClick={() => {
                select(i);
                search("");
              }}
              className="px-3 py-1.5 rounded-lg text-white/60 hover:text-white aria-pressed:bg-white/10 aria-pressed:text-white cursor-pointer t-fast"
            >
              {label}
            </button>
          ))}
        </nav>
        {group === 1 && !query && (
          <p className="text-white/55">
            {tr("Нажмите на назначение, затем клавишу или кнопку мыши. Backspace очищает, Esc отменяет. Старые версии используют числовые коды.")}
          </p>
        )}
        <fieldset disabled={busy} className="divide-y divide-white/5">
          {visible.map((id) => {
            const item = spec(id);
            const value = values[id] ?? base[id] ?? item.initial;
            const checked = Object.hasOwn(values, id);
            return (
              <div className="flex items-center gap-4 py-2 min-h-12" key={id} title={id}>
                <SlateCheckbox
                  className="min-w-0 flex-1 break-all"
                  label={item.label}
                  checked={checked}
                  onChange={(enabled) => {
                    const next = { ...values };
                    if (enabled) next[id] = value;
                    else delete next[id];
                    update({ values: next });
                  }}
                />
                <div className="w-[44%] max-w-72 flex justify-end">
                  <Editor item={item} id={id} value={value} change={(v) => update({ values: { ...values, [id]: v } })} />
                </div>
              </div>
            );
          })}
          {!visible.length && <p className="py-6 text-center text-white/50">{tr("Нет настроек с таким фильтром")}</p>}
        </fieldset>
        <p className="text-white/50">
          {tr("Загрузите настройки из сборки, чтобы увидеть дополнительные параметры и клавиши модов из options.txt. Набор поддерживаемых настроек зависит от версии игры.")}
        </p>
      </section>
    </div>
  );
}
