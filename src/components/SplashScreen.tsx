import React from "react";

interface SplashScreenProps {
  visible: boolean;
  stage: string;
  progress: number;
  version: string;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({
  visible,
  stage,
  progress,
  version,
}) => {
  return (
    <div
      aria-hidden={!visible}
      className={`fixed inset-0 z-[100] bg-[#141415] flex flex-col items-center justify-center select-none pointer-events-none ${
        visible
          ? "opacity-100 scale-100"
          : "opacity-0 scale-[1.02]"
      }`}
      style={{
        transition:
          "opacity 320ms cubic-bezier(0.22, 1, 0.36, 1), transform 360ms cubic-bezier(0.22, 1, 0.36, 1)",
      }}
    >
      <div className="flex flex-col items-center gap-5">
        {/* Animated two-slab Slate mark */}
        <svg
          width="44"
          height="44"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M12 12.6L21 16.4L12 20.2L3 16.4L12 12.6Z"
            fill="#4cc38a"
            className="animate-slab-bottom"
          />
          <path
            d="M12 4.2L21 8L12 11.8L3 8L12 4.2Z"
            fill="#ededed"
            className="animate-slab-top"
          />
        </svg>

        <div className="flex items-baseline gap-2">
          <span className="text-[20px] font-medium text-[#ededed] tracking-[-0.015em]">
            Slate
          </span>
          <span className="font-mono-num text-[12px] text-[#85858b]">
            {version}
          </span>
        </div>

        {/* Progress track */}
        <div className="w-[184px] flex flex-col items-center gap-2">
          <div className="w-full h-[3px] rounded-full bg-[#232325] overflow-hidden">
            <div
              className="h-full bg-[#4cc38a] rounded-full"
              style={{
                width: `${Math.max(12, Math.min(100, progress))}%`,
                transition: "width 240ms cubic-bezier(0.22, 1, 0.36, 1)",
              }}
            />
          </div>
          <span className="font-mono-num text-[11px] text-[#85858b]">
            {stage}
          </span>
        </div>
      </div>
    </div>
  );
};
