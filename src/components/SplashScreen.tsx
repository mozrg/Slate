import React, { useEffect } from "react";

interface SplashScreenProps {
  visible: boolean;
  stage: string;
  progress: number;
  version: string;
}

/**
 * Syncs live bootstrap progress & smooth fade-out directly onto the pre-JS
 * `#boot-splash` layer in `index.html` so the animated icon starts on frame 1
 * with zero blank-screen delay and never resets when React mounts.
 */
export const SplashScreen: React.FC<SplashScreenProps> = ({
  visible,
  stage,
  progress,
  version,
}) => {
  useEffect(() => {
    const verEl = document.getElementById("boot-splash-ver");
    const fillEl = document.getElementById("boot-splash-fill");
    const stageEl = document.getElementById("boot-splash-stage");
    if (verEl) verEl.textContent = version;
    if (fillEl) {
      fillEl.style.width = `${Math.max(12, Math.min(100, progress))}%`;
    }
    if (stageEl) stageEl.textContent = stage;
  }, [stage, progress, version]);

  useEffect(() => {
    const splash = document.getElementById("boot-splash");
    if (!splash) return;
    if (!visible) {
      splash.classList.add("is-hidden");
      splash.setAttribute("aria-hidden", "true");
      const timer = setTimeout(() => {
        splash.remove();
      }, 340);
      return () => clearTimeout(timer);
    }
  }, [visible]);

  return null;
};
