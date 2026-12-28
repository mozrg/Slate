import { useText } from "../translate";
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Minus, Plus, Search, LayoutGrid, List } from "lucide-react";

// Use the original sidebar button for both navigation levels.
type NavIcon = React.FC<{ size?: number; strokeWidth?: number; className?: string }>;

function navAppearance(active: boolean) {
  return active
    ? "surface-active text-[#ededed] font-medium"
    : "border-transparent text-[#a1a1a6] hover:text-[#ededed] hover:bg-[#19191b]";
}

export function SlateNavButton({
  icon: Icon, label, active, meta, tab = false, disabled, onClick,
}: {
  icon: NavIcon;
  label: string;
  active: boolean;
  meta?: React.ReactNode;
  tab?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-current={!tab && active ? "page" : undefined}
      aria-pressed={tab ? active : undefined}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={`h-9 px-2.5 rounded-[8px] border flex items-center text-[14px] t-fast cursor-pointer ${
        tab ? "justify-center" : "justify-between"
      } ${navAppearance(active)}`}
    >
      <span className="flex items-center gap-2.5 min-w-0">
        <span className="w-4 flex items-center justify-center shrink-0">
          <Icon size={16} strokeWidth={1.5} className={active ? "text-[#ededed]" : "text-[#85858b]"} />
        </span>
        <span className="nav-label truncate">{label}</span>
      </span>
      {meta && <span className="nav-meta flex items-center">{meta}</span>}
    </button>
  );
}

type LayoutMode = "grid" | "list";
export function ViewSwitch({ mode, onChange, label }: {
  mode: LayoutMode;
  onChange: (mode: LayoutMode) => void;
  label: string;
}) {
  const tr = useText();
  return (
    <div className="library-switch" role="group" aria-label={label}>
      {([["grid", tr("Сетка"), LayoutGrid], ["list", tr("Список"), List]] as const).map(([id, title, Icon]) => (
        <button type="button" key={id} title={title} aria-label={title} aria-pressed={mode === id}
          className={`size-9 grid place-items-center border rounded-[8px] t-fast cursor-pointer ${navAppearance(mode === id)}`}
          onClick={() => onChange(id)}>
          <Icon size={16} strokeWidth={1.5} />
        </button>
      ))}
    </div>
  );
}

/* ── Custom Geometric Spinner ──────────────────────────────────────────────── */
export const SlateSpinner: React.FC<{
  size?: number;
  className?: string;
}> = ({ size = 15, className = "text-[#4cc38a]" }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 20 20"
    fill="none"
    aria-hidden="true"
    className={`animate-slate-spin shrink-0 ${className}`}
  >
    <circle
      cx="10"
      cy="10"
      r="7.5"
      stroke="currentColor"
      strokeOpacity="0.2"
      strokeWidth="2"
    />
    <path
      d="M17.5 10a7.5 7.5 0 0 0-7.5-7.5"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    />
  </svg>
);

/* ── Custom Checkbox (zero native OS chrome, animated stroke draw) ─────────── */
interface SlateCheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: React.ReactNode;
  disabled?: boolean;
  className?: string;
}

export const SlateCheckbox: React.FC<SlateCheckboxProps> = ({
  checked,
  onChange,
  label,
  disabled = false,
  className = "",
}) => (
  <button
    type="button"
    role="checkbox"
    aria-checked={checked}
    disabled={disabled}
    onClick={() => !disabled && onChange(!checked)}
    className={`inline-flex items-center gap-2 select-none group cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${className}`}
  >
    <span
      className={`w-4 h-4 rounded-[5px] border flex items-center justify-center shrink-0 t-fast group-active:scale-[0.92] ${
        checked
          ? "bg-[var(--accent)] border-[var(--accent)]"
          : "bg-[#141415] border-[rgba(237,237,237,0.16)] group-hover:border-[rgba(237,237,237,0.3)]"
      }`}
    >
      <svg
        width="11"
        height="11"
        viewBox="0 0 12 12"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M2.5 6.3L4.9 8.7L9.5 3.5"
          stroke="#0c1712"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="slate-tick"
        />
      </svg>
    </span>
    {label !== undefined && (
      <span className="text-[12px] text-[#a1a1a6] group-hover:text-[#ededed] t-fast">
        {label}
      </span>
    )}
  </button>
);

/* ── Custom Switch (compositor-only sliding thumb) ─────────────────────────── */
interface SlateSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
}

export const SlateSwitch: React.FC<SlateSwitchProps> = ({
  checked,
  onChange,
  disabled = false,
  ariaLabel,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    disabled={disabled}
    onClick={() => !disabled && onChange(!checked)}
    className={`relative w-9 h-5 rounded-full border p-0.5 shrink-0 t-fast active:scale-[0.96] cursor-pointer disabled:opacity-45 ${
      checked
        ? "bg-[var(--accent)] border-[var(--accent)]"
        : "bg-[#232325] border-[rgba(237,237,237,0.12)] hover:border-[rgba(237,237,237,0.2)]"
    }`}
  >
    <span
      className="block w-3.5 h-3.5 rounded-full bg-[#141415] t-fast"
      style={{
        transform: checked ? "translateX(16px)" : "translateX(0px)",
      }}
    />
  </button>
);

/* ── Custom Dropdown Select (rendered in document.body Portal — zero clipping/bleed) ── */
export interface SlateSelectOption {
  value: string;
  label: string;
  meta?: string;
  dotColor?: string;
}

interface SlateSelectProps {
  value: string;
  options: SlateSelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  searchable?: boolean;
  searchPlaceholder?: string;
  mono?: boolean;
  size?: "sm" | "md";
  align?: "left" | "right";
  className?: string;
  menuClassName?: string;
}

export const SlateSelect: React.FC<SlateSelectProps> = ({
  value,
  options,
  onChange,
  placeholder = "—",
  disabled = false,
  searchable = false,
  searchPlaceholder = "Search",
  mono = false,
  size = "md",
  align = "left",
  className = "",
  menuClassName = "",
}) => {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [menuPos, setMenuPos] = useState<{
    top: number;
    left: number;
    minWidth: number;
    openUp: boolean;
  } | null>(null);

  const selected = useMemo(
    () => options.find((o) => o.value === value) ?? null,
    [options, value]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.meta && o.meta.toLowerCase().includes(q))
    );
  }, [options, search]);

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const estimatedHeight = Math.min(280, Math.max(80, options.length * 36 + (searchable ? 46 : 12)));
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const openUp = spaceBelow < estimatedHeight && rect.top > estimatedHeight;
    const top = openUp ? Math.max(12, rect.top - 6) : rect.bottom + 6;
    const left = align === "right" ? rect.right : rect.left;
    setMenuPos({
      top,
      left,
      minWidth: rect.width,
      openUp,
    });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, options.length, align]);

  useEffect(() => {
    if (!open) {
      setSearch("");
      return;
    }
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  const heightCls =
    size === "sm" ? "h-8 text-[12px] px-2.5" : "h-9 text-[13px] px-3";

  return (
    <div className={`relative ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((o) => !o)}
        className={`w-full ${heightCls} rounded-[8px] bg-[#141415] border flex items-center justify-between gap-2 t-fast active:scale-[0.99] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
          open
            ? "border-[rgba(237,237,237,0.24)] bg-[#19191b]"
            : "border-[rgba(237,237,237,0.1)] hover:border-[rgba(237,237,237,0.18)]"
        }`}
      >
        <span
          className={`flex items-center gap-2 min-w-0 truncate ${
            mono ? "font-mono-num" : ""
          } ${selected ? "text-[#ededed]" : "text-[#85858b]"}`}
        >
          {selected?.dotColor && (
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: selected.dotColor }}
            />
          )}
          <span className="truncate">
            {selected ? selected.label : placeholder}
          </span>
        </span>
        <ChevronDown
          size={14}
          strokeWidth={1.5}
          className="text-[#85858b] shrink-0 t-fast"
          style={{ transform: open ? "rotate(180deg)" : "rotate(0deg)" }}
        />
      </button>

      {open &&
        menuPos &&
        createPortal(
          <div
            ref={menuRef}
            onMouseDown={(e) => e.stopPropagation()}
            style={{
              position: "fixed",
              top: menuPos.top,
              left: align === "right" ? undefined : menuPos.left,
              right:
                align === "right"
                  ? Math.max(12, window.innerWidth - menuPos.left)
                  : undefined,
              minWidth: menuPos.minWidth,
              transform: menuPos.openUp ? "translateY(-100%)" : undefined,
              zIndex: 9999,
            }}
            className={`max-w-[380px] rounded-[10px] bg-[#19191b] border border-[rgba(237,237,237,0.16)] shadow-[0_16px_44px_rgba(0,0,0,0.7)] overflow-hidden ${
              menuPos.openUp ? "animate-popover-up" : "animate-popover-in"
            } ${menuClassName}`}
          >
            {searchable && (
              <div className="p-2 border-b border-[rgba(237,237,237,0.08)]">
                <div className="relative">
                  <Search
                    size={13}
                    strokeWidth={1.5}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#85858b]"
                  />
                  <input
                    type="text"
                    autoFocus
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={searchPlaceholder}
                    className="w-full h-7 pl-7 pr-2 rounded-[6px] bg-[#141415] border border-[rgba(237,237,237,0.08)] text-[12px] text-[#ededed] placeholder:text-[#85858b] outline-none"
                  />
                </div>
              </div>
            )}

            <div style={{maxHeight:Math.max(48,Math.min(240,(menuPos.openUp?menuPos.top:window.innerHeight-menuPos.top)-(searchable?64:16)))}} className="overflow-y-auto p-1 flex flex-col gap-0.5">
              {filtered.length === 0 ? (
                <div className="py-4 text-center text-[12px] text-[#85858b]">
                  —
                </div>
              ) : (
                filtered.map((opt) => {
                  const isSelected = opt.value === value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        onChange(opt.value);
                        setOpen(false);
                      }}
                      className={`w-full min-h-8 px-2.5 py-1.5 rounded-[6px] flex items-center justify-between gap-3 text-left text-[13px] t-fast cursor-pointer ${
                        isSelected
                          ? "bg-[#232325] text-[#ededed]"
                          : "text-[#a1a1a6] hover:bg-[#232325]/65 hover:text-[#ededed]"
                      }`}
                    >
                      <span
                        className={`flex items-center gap-2 min-w-0 truncate ${
                          mono ? "font-mono-num text-[12px]" : ""
                        }`}
                      >
                        {opt.dotColor && (
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: opt.dotColor }}
                          />
                        )}
                        <span className="truncate">{opt.label}</span>
                      </span>
                      <span className="flex items-center gap-2 shrink-0">
                        {opt.meta && (
                          <span className="font-mono-num text-[11px] text-[#85858b]">
                            {opt.meta}
                          </span>
                        )}
                        {isSelected && (
                          <Check
                            size={13}
                            strokeWidth={1.75}
                            className="text-[#4cc38a]"
                          />
                        )}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

/* ── Custom Pointer Slider (centered accurately, zero double-translate bug) ── */
interface SlateSliderProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  onCommit?: (value: number) => void;
  disabled?: boolean;
}

export const SlateSlider: React.FC<SlateSliderProps> = ({
  value,
  min,
  max,
  step = 1,
  onChange,
  onCommit,
  disabled = false,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const clamped = Math.min(max, Math.max(min, value));
  const pct = max > min ? ((clamped - min) / (max - min)) * 100 : 0;

  const valueFromClientX = (clientX: number): number => {
    const el = trackRef.current;
    if (!el) return clamped;
    const rect = el.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const raw = min + ratio * (max - min);
    const snapped = Math.round((raw - min) / step) * step + min;
    return Math.min(max, Math.max(min, snapped));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    const next = valueFromClientX(e.clientX);
    onChange(next);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || disabled) return;
    const next = valueFromClientX(e.clientX);
    if (next !== value) onChange(next);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    setDragging(false);
    const finalVal = valueFromClientX(e.clientX);
    onChange(finalVal);
    onCommit?.(finalVal);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    let next = value;
    if (e.key === "ArrowRight" || e.key === "ArrowUp")
      next = Math.min(max, value + step);
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown")
      next = Math.max(min, value - step);
    else return;
    e.preventDefault();
    onChange(next);
    onCommit?.(next);
  };

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={clamped}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onKeyDown={handleKeyDown}
      className={`relative h-7 flex items-center select-none touch-none px-1.5 ${
        disabled ? "opacity-45 cursor-not-allowed" : "cursor-pointer"
      }`}
    >
      {/* Inner coordinate wrapper so handle stays strictly inside the bounds */}
      <div className="relative w-full h-1.5 rounded-full bg-[#232325] border border-[rgba(237,237,237,0.08)]">
        {/* Filled active track */}
        <div
          className="absolute inset-y-0 left-0 bg-[#4cc38a] rounded-full pointer-events-none"
          style={{
            width: `${pct}%`,
            transition: dragging
              ? "none"
              : "width 110ms cubic-bezier(0.22, 1, 0.36, 1)",
          }}
        />

        {/* Tactile centered handle — ONLY transform, no Tailwind translate utility conflict */}
        <div
          className="absolute w-3.5 h-3.5 rounded-[4px] bg-[#ededed] border border-[#141415] shadow-[0_1px_5px_rgba(0,0,0,0.55)] pointer-events-none"
          style={{
            top: "50%",
            left: `${pct}%`,
            transform: `translate(-50%, -50%) scale(${dragging ? 1.15 : 1})`,
            transition: dragging
              ? "transform 90ms cubic-bezier(0.22, 1, 0.36, 1)"
              : "left 110ms cubic-bezier(0.22, 1, 0.36, 1), transform 130ms cubic-bezier(0.22, 1, 0.36, 1)",
          }}
        />
      </div>
    </div>
  );
};

/* ── Custom Numeric Stepper (zero browser spinners) ────────────────────────── */
interface SlateNumberStepperProps {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (value: number) => void;
}

export const SlateNumberStepper: React.FC<SlateNumberStepperProps> = ({
  value,
  min = 0,
  max = 9999,
  step = 10,
  onChange,
}) => (
  <div className="h-9 rounded-[8px] bg-[#141415] border border-[rgba(237,237,237,0.1)] flex items-center overflow-hidden">
    <button
      type="button"
      onClick={() => onChange(Math.max(min, value - step))}
      className="w-8 h-full flex items-center justify-center text-[#85858b] hover:text-[#ededed] hover:bg-[#232325] t-fast active:scale-[0.94] cursor-pointer"
    >
      <Minus size={13} strokeWidth={1.5} />
    </button>
    <input
      type="number"
      value={value}
      min={min}
      max={max}
      onChange={(e) => {
        const parsed = Number(e.target.value);
        if (!Number.isNaN(parsed)) onChange(parsed);
      }}
      className="flex-1 min-w-0 bg-transparent text-center font-mono-num text-[13px] text-[#ededed] outline-none"
    />
    <button
      type="button"
      onClick={() => onChange(Math.min(max, value + step))}
      className="w-8 h-full flex items-center justify-center text-[#85858b] hover:text-[#ededed] hover:bg-[#232325] t-fast active:scale-[0.94] cursor-pointer"
    >
      <Plus size={13} strokeWidth={1.5} />
    </button>
  </div>
);

/* ── Custom Segmented Tabs with Smooth Sliding Indicator ───────────────────── */
export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

interface SlateSegmentedProps<T extends string> {
  value: T;
  options: Array<SegmentedOption<T>>;
  onChange: (value: T) => void;
  fullWidth?: boolean;
  className?: string;
}

export function SlateSegmented<T extends string>({
  value,
  options,
  onChange,
  fullWidth = false,
  className = "",
}: SlateSegmentedProps<T>) {
  const activeIdx = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );

  return (
    <div
      className={`relative p-1 rounded-[8px] bg-[#141415] border border-[rgba(237,237,237,0.08)] inline-grid select-none ${
        fullWidth ? "w-full" : ""
      } ${className}`}
      style={{
        gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))`,
      }}
    >
      <div
        aria-hidden="true"
        className="absolute top-1 bottom-1 left-1 rounded-[6px] surface-active border pointer-events-none"
        style={{
          width: `calc((100% - 8px) / ${options.length})`,
          transform: `translateX(${activeIdx * 100}%)`,
          transition: "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)",
        }}
      />
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={`relative z-10 h-7 px-3 rounded-[6px] text-[12px] whitespace-nowrap t-fast cursor-pointer ${
              active
                ? "text-[#ededed] font-medium"
                : "text-[#85858b] hover:text-[#a1a1a6]"
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
