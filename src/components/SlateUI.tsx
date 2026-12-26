import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Minus, Plus, Search } from "lucide-react";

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
          ? "bg-[#4cc38a] border-[#4cc38a]"
          : "bg-[#141415] border-[rgba(237,237,237,0.16)] group-hover:border-[rgba(237,237,237,0.3)]"
      }`}
    >
      {checked && (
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
            className="animate-check-draw"
          />
        </svg>
      )}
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
        ? "bg-[#4cc38a] border-[#4cc38a]"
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

/* ── Custom Dropdown Select (zero native <select>, searchable & animated) ──── */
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
  const rootRef = useRef<HTMLDivElement | null>(null);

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

  useEffect(() => {
    if (!open) {
      setSearch("");
      return;
    }
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const heightCls = size === "sm" ? "h-8 text-[12px] px-2.5" : "h-9 text-[13px] px-3";

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((o) => !o)}
        className={`w-full ${heightCls} rounded-[8px] bg-[#141415] border flex items-center justify-between gap-2 t-fast active:scale-[0.99] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
          open
            ? "border-[rgba(237,237,237,0.22)] bg-[#19191b]"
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
          <span className="truncate">{selected ? selected.label : placeholder}</span>
        </span>
        <ChevronDown
          size={14}
          strokeWidth={1.5}
          className="text-[#85858b] shrink-0 t-fast"
          style={{ transform: open ? "rotate(180deg)" : "rotate(0deg)" }}
        />
      </button>

      {open && (
        <div
          className={`absolute z-50 mt-1.5 min-w-full w-max max-w-[360px] rounded-[10px] bg-[#19191b] border border-[rgba(237,237,237,0.14)] shadow-[0_12px_32px_rgba(0,0,0,0.55)] overflow-hidden animate-popover-in ${
            align === "right" ? "right-0" : "left-0"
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

          <div className="max-h-[240px] overflow-y-auto p-1 flex flex-col gap-0.5">
            {filtered.length === 0 ? (
              <div className="py-4 text-center text-[12px] text-[#85858b]">—</div>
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
        </div>
      )}
    </div>
  );
};

/* ── Custom Pointer Slider (zero native <input type="range">) ──────────────── */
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
    if (e.key === "ArrowRight" || e.key === "ArrowUp") next = Math.min(max, value + step);
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown") next = Math.max(min, value - step);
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
      className={`relative h-6 flex items-center select-none touch-none ${
        disabled ? "opacity-45 cursor-not-allowed" : "cursor-pointer"
      }`}
    >
      {/* Track background */}
      <div className="w-full h-1.5 rounded-full bg-[#232325] border border-[rgba(237,237,237,0.06)] overflow-hidden">
        <div
          className="h-full bg-[#4cc38a] rounded-full"
          style={{
            width: `${pct}%`,
            transition: dragging ? "none" : "width 120ms cubic-bezier(0.22, 1, 0.36, 1)",
          }}
        />
      </div>

      {/* Tactile handle */}
      <div
        className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-[4px] bg-[#ededed] border border-[#141415] shadow-[0_1px_4px_rgba(0,0,0,0.5)]"
        style={{
          left: `${pct}%`,
          transform: `translate(-50%, -50%) scale(${dragging ? 1.15 : 1})`,
          transition: dragging
            ? "transform 100ms cubic-bezier(0.22, 1, 0.36, 1)"
            : "left 120ms cubic-bezier(0.22, 1, 0.36, 1), transform 140ms cubic-bezier(0.22, 1, 0.36, 1)",
        }}
      />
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
      {/* Sliding active pill */}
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
