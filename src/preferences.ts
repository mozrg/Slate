import { useState } from "react";

export function usePreference<T>(key: string, fallback: T, valid: (value: unknown) => value is T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? "null");
      if (valid(saved)) return saved;
    } catch { /* A damaged preference should not prevent startup. */ }
    return fallback;
  });
  const [failed, setFailed] = useState(false);
  function save(next: T) {
    setValue(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setFailed(false);
    } catch { setFailed(true); }
  }
  return [value, save, failed] as const;
}
