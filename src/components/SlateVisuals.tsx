import React, { useEffect, useRef } from "react";
import type { ModLoader } from "../types";

/** Flat geometric Slate emblem: two solid isometric slabs, zero gradients or glow. */
export const SlateMark: React.FC<{ size?: number }> = ({ size = 20 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    className="shrink-0"
  >
    <path d="M12 12.6L21 16.4L12 20.2L3 16.4L12 12.6Z" fill="#4cc38a" />
    <path d="M12 4.2L21 8L12 11.8L3 8L12 4.2Z" fill="#ededed" />
  </svg>
);

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const SKIN_TONES = [
  ["#c69c72", "#b88c62"],
  ["#d9b38c", "#cba279"],
  ["#9e6f4a", "#8d603d"],
  ["#e2c4a8", "#d2b193"],
  ["#7d5336", "#6d462b"],
];

const HAIR_TONES = [
  ["#2e241f", "#231b17"],
  ["#4b3423", "#3b281a"],
  ["#1d1f23", "#15171a"],
  ["#6e4a2d", "#5c3d24"],
  ["#3a443e", "#2d3630"],
];

const EYE_TONES = ["#3b6e56", "#3b5875", "#5a4636", "#3d5e49", "#4f5460"];

/** Crisp 1:1 pixelated Minecraft player head (real skin crop for Microsoft, deterministic pixel face for Offline). */
export const PlayerHead: React.FC<{
  username: string;
  skinUrl?: string | null;
  size?: number;
  className?: string;
}> = ({ username, skinUrl, size = 32, className = "" }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.imageSmoothingEnabled = false;

    const drawOfflineHead = () => {
      const h = hashString(username.toLowerCase() || "steve");
      const [skinA, skinB] = SKIN_TONES[h % SKIN_TONES.length];
      const [hairA, hairB] = HAIR_TONES[(h >>> 3) % HAIR_TONES.length];
      const eye = EYE_TONES[(h >>> 6) % EYE_TONES.length];
      const hasBeard = (h >>> 9) % 3 === 0;
      const hairStyle = (h >>> 11) % 3;

      // Base skin 8x8
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          ctx.fillStyle = (x + y) % 2 === 0 ? skinA : skinB;
          ctx.fillRect(x, y, 1, 1);
        }
      }

      // Hair rows
      for (let x = 0; x < 8; x++) {
        ctx.fillStyle = x % 2 === 0 ? hairA : hairB;
        ctx.fillRect(x, 0, 1, 1);
        ctx.fillRect(x, 1, 1, 1);
      }
      // Sideburns / fringe variations
      if (hairStyle === 0) {
        ctx.fillStyle = hairA;
        ctx.fillRect(0, 2, 1, 1);
        ctx.fillRect(7, 2, 1, 1);
      } else if (hairStyle === 1) {
        ctx.fillStyle = hairA;
        ctx.fillRect(0, 2, 2, 1);
        ctx.fillRect(6, 2, 2, 1);
        ctx.fillRect(0, 3, 1, 1);
        ctx.fillRect(7, 3, 1, 1);
      } else {
        ctx.fillStyle = hairB;
        ctx.fillRect(0, 2, 1, 2);
        ctx.fillRect(7, 2, 1, 2);
        ctx.fillRect(1, 2, 1, 1);
      }

      // Eyes (classic Steve/Alex proportion on row 4)
      ctx.fillStyle = "#e8e8ea";
      ctx.fillRect(1, 4, 1, 1);
      ctx.fillRect(6, 4, 1, 1);
      ctx.fillStyle = eye;
      ctx.fillRect(2, 4, 1, 1);
      ctx.fillRect(5, 4, 1, 1);

      // Nose bridge
      ctx.fillStyle = skinB;
      ctx.fillRect(3, 5, 2, 1);

      // Mouth / beard
      if (hasBeard) {
        ctx.fillStyle = hairB;
        ctx.fillRect(2, 6, 4, 1);
        ctx.fillRect(2, 7, 1, 1);
        ctx.fillRect(5, 7, 1, 1);
        ctx.fillRect(3, 7, 2, 1);
      } else {
        ctx.fillStyle = "#8c5f47";
        ctx.fillRect(3, 6, 2, 1);
      }
    };

    drawOfflineHead();

    if (skinUrl) {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        ctx.clearRect(0, 0, 8, 8);
        ctx.imageSmoothingEnabled = false;
        // Crop base face (8,8,8,8) + hat layer (40,8,8,8)
        ctx.drawImage(img, 8, 8, 8, 8, 0, 0, 8, 8);
        ctx.drawImage(img, 40, 8, 8, 8, 0, 0, 8, 8);
      };
      img.src = skinUrl;
    }
  }, [username, skinUrl]);

  return (
    <canvas
      ref={canvasRef}
      width={8}
      height={8}
      style={{ width: size, height: size }}
      className={`pixelated shrink-0 rounded-[6px] border border-[rgba(237,237,237,0.1)] bg-[#19191b] ${className}`}
      aria-label={username}
    />
  );
};

interface BlockPalette {
  top: string;
  left: string;
  right: string;
  accentTop: string;
  accentLeft: string;
  accentRight: string;
}

const LOADER_PALETTES: Record<ModLoader, BlockPalette> = {
  fabric: {
    top: "#3a3d40",
    left: "#26282b",
    right: "#1c1d20",
    accentTop: "#52b788",
    accentLeft: "#378a64",
    accentRight: "#266146",
  },
  neoforge: {
    top: "#3b3a3d",
    left: "#272629",
    right: "#1d1c1f",
    accentTop: "#d98a5b",
    accentLeft: "#a8643d",
    accentRight: "#784528",
  },
  forge: {
    top: "#3b3c3e",
    left: "#27282a",
    right: "#1d1e20",
    accentTop: "#c8a962",
    accentLeft: "#977d42",
    accentRight: "#6a572c",
  },
  quilt: {
    top: "#393c40",
    left: "#25282c",
    right: "#1b1d20",
    accentTop: "#63b3b8",
    accentLeft: "#448388",
    accentRight: "#2f5d61",
  },
  vanilla: {
    top: "#3b3c3d",
    left: "#272829",
    right: "#1d1e1f",
    accentTop: "#6fa36b",
    accentLeft: "#4c7449",
    accentRight: "#365234",
  },
};

interface IsoCubeProps {
  x: number;
  y: number;
  s?: number;
  top: string;
  left: string;
  right: string;
  stroke?: string;
}

const IsoCube: React.FC<IsoCubeProps> = ({
  x,
  y,
  s = 22,
  top,
  left,
  right,
  stroke = "rgba(237,237,237,0.08)",
}) => {
  const dx = s * 0.866;
  const dy = s * 0.5;
  const pTop = `${x},${y - s} ${x + dx},${y - dy} ${x},${y} ${x - dx},${y - dy}`;
  const pLeft = `${x - dx},${y - dy} ${x},${y} ${x},${y + s} ${x - dx},${y + dy}`;
  const pRight = `${x + dx},${y - dy} ${x},${y} ${x},${y + s} ${x + dx},${y + dy}`;
  return (
    <g stroke={stroke} strokeWidth="0.75" strokeLinejoin="round">
      <polygon points={pTop} fill={top} />
      <polygon points={pLeft} fill={left} />
      <polygon points={pRight} fill={right} />
    </g>
  );
};

/** Tactile isometric deepslate voxel diorama — the quiet material moment for the active instance card. */
export const InstanceDiorama: React.FC<{
  loader: ModLoader;
  isRunning: boolean;
}> = ({ loader, isRunning }) => {
  const p = LOADER_PALETTES[loader];
  const s = 22;
  const dx = s * 0.866;
  const dy = s * 0.5;
  const cx = 104;
  const cy = 84;

  // Isometric grid helper (gx, gy, gz)
  const iso = (gx: number, gy: number, gz: number) => ({
    x: cx + (gx - gy) * dx,
    y: cy + (gx + gy) * dy - gz * s,
  });

  // Back-to-front painter's order
  const baseCubes: Array<{ gx: number; gy: number; gz: number; accent?: boolean }> = [
    { gx: -1, gy: -1, gz: 0 },
    { gx: 0, gy: -1, gz: 0 },
    { gx: -1, gy: 0, gz: 0 },
    { gx: 1, gy: -1, gz: 0 },
    { gx: 0, gy: 0, gz: 0 },
    { gx: -1, gy: 1, gz: 0 },
    { gx: 1, gy: 0, gz: 0 },
    { gx: 0, gy: 1, gz: 0 },
    { gx: 1, gy: 1, gz: 0 },
    // Elevated sculpted blocks
    { gx: -1, gy: -1, gz: 1 },
    { gx: 0, gy: -1, gz: 1, accent: true },
    { gx: 0, gy: 0, gz: 1, accent: true },
    { gx: -1, gy: 0, gz: 1 },
    // Crown block
    { gx: 0, gy: -1, gz: 2, accent: true },
  ];

  return (
    <svg
      width="208"
      height="148"
      viewBox="0 0 208 148"
      fill="none"
      aria-hidden="true"
      className="select-none shrink-0"
    >
      {/* Subtle ground plane outline */}
      <polygon
        points={`${cx},${cy - dy * 4.2} ${cx + dx * 4.2},${cy + dy * 0} ${cx},${cy + dy * 4.2} ${cx - dx * 4.2},${cy + dy * 0}`}
        fill="none"
        stroke="rgba(237,237,237,0.05)"
        strokeWidth="1"
      />
      {baseCubes.map((c, idx) => {
        const pos = iso(c.gx, c.gy, c.gz);
        return (
          <IsoCube
            key={idx}
            x={pos.x}
            y={pos.y}
            s={s}
            top={c.accent ? p.accentTop : p.top}
            left={c.accent ? p.accentLeft : p.left}
            right={c.accent ? p.accentRight : p.right}
            stroke={
              c.accent && isRunning
                ? "rgba(237,237,237,0.22)"
                : "rgba(237,237,237,0.08)"
            }
          />
        );
      })}
    </svg>
  );
};
