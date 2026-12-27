import React, { useEffect, useRef } from "react";
import type { ModLoader } from "../types";

export const SlateMark: React.FC<{ size?: number }> = ({ size = 20 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    className="slate-mark shrink-0"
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

function drawOfflineHeadCanvas(ctx: CanvasRenderingContext2D, username: string) {
  const h = hashString(username.toLowerCase() || "steve");
  const [skinA, skinB] = SKIN_TONES[h % SKIN_TONES.length];
  const [hairA, hairB] = HAIR_TONES[(h >>> 3) % HAIR_TONES.length];
  const eye = EYE_TONES[(h >>> 6) % EYE_TONES.length];
  const hasBeard = (h >>> 9) % 3 === 0;
  const hairStyle = (h >>> 11) % 3;

  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? skinA : skinB;
      ctx.fillRect(x, y, 1, 1);
    }
  }
  for (let x = 0; x < 8; x++) {
    ctx.fillStyle = x % 2 === 0 ? hairA : hairB;
    ctx.fillRect(x, 0, 1, 1);
    ctx.fillRect(x, 1, 1, 1);
  }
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
  ctx.fillStyle = "#e8e8ea";
  ctx.fillRect(1, 4, 1, 1);
  ctx.fillRect(6, 4, 1, 1);
  ctx.fillStyle = eye;
  ctx.fillRect(2, 4, 1, 1);
  ctx.fillRect(5, 4, 1, 1);
  ctx.fillStyle = skinB;
  ctx.fillRect(3, 5, 2, 1);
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
}

export const PlayerHead: React.FC<{
  username: string;
  skinUrl?: string | null;
  skinDataUrl?: string | null;
  size?: number;
  className?: string;
}> = ({ username, skinUrl, skinDataUrl, size = 32, className = "" }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.imageSmoothingEnabled = false;
    drawOfflineHeadCanvas(ctx, username);

    const src = skinDataUrl || skinUrl;
    if (src) {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        ctx.clearRect(0, 0, 8, 8);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, 8, 8, 8, 8, 0, 0, 8, 8);
        ctx.drawImage(img, 40, 8, 8, 8, 0, 0, 8, 8);
      };
      img.src = src;
    }
  }, [username, skinUrl, skinDataUrl]);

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

/** Full-body crisp pixel-art Minecraft character preview supporting Classic/Slim arms, Hat overlays & Capes */
export const SkinCharacterPreview: React.FC<{
  username: string;
  skinUrl?: string | null;
  skinDataUrl?: string | null;
  capeDataUrl?: string | null;
  model?: string;
  view?: "front" | "back";
}> = ({
  username,
  skinUrl,
  skinDataUrl,
  capeDataUrl,
  model = "classic",
  view = "front",
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, 20, 34);

    const isSlim = model === "slim";
    const armW = isSlim ? 3 : 4;
    const leftArmX = isSlim ? 3 : 2;
    const rightArmX = 14;

    const drawDefaultBody = () => {
      // Head
      const headCanvas = document.createElement("canvas");
      headCanvas.width = 8;
      headCanvas.height = 8;
      const hctx = headCanvas.getContext("2d");
      if (hctx) {
        drawOfflineHeadCanvas(hctx, username);
        ctx.drawImage(headCanvas, 6, 1);
      }
      // Torso (slate tunic)
      ctx.fillStyle = "#354a42";
      ctx.fillRect(6, 9, 8, 12);
      ctx.fillStyle = "#2b3d36";
      ctx.fillRect(6, 18, 8, 3);
      // Arms
      ctx.fillStyle = "#c69c72";
      ctx.fillRect(leftArmX, 9, armW, 12);
      ctx.fillRect(rightArmX, 9, armW, 12);
      ctx.fillStyle = "#354a42";
      ctx.fillRect(leftArmX, 9, armW, 4);
      ctx.fillRect(rightArmX, 9, armW, 4);
      // Legs
      ctx.fillStyle = "#282a30";
      ctx.fillRect(6, 21, 4, 12);
      ctx.fillRect(10, 21, 4, 12);
      ctx.fillStyle = "#1d1e22";
      ctx.fillRect(6, 30, 4, 3);
      ctx.fillRect(10, 30, 4, 3);
    };

    const drawCape = () => {
      if (view !== "back" || !capeDataUrl) return;
      const capeImg = new Image();
      capeImg.onload = () => {
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(capeImg, 1, 1, 10, 16, 5, 9, 10, 16);
      };
      capeImg.src = capeDataUrl;
    };

    const src = skinDataUrl || skinUrl;
    if (!src) {
      drawDefaultBody();
      drawCape();
      return;
    }

    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      ctx.clearRect(0, 0, 20, 34);
      ctx.imageSmoothingEnabled = false;
      const isModern = img.height >= 64;

      if (view === "front") {
        // Head + Hat
        ctx.drawImage(img, 8, 8, 8, 8, 6, 1, 8, 8);
        ctx.drawImage(img, 40, 8, 8, 8, 6, 1, 8, 8);
        // Body + Jacket
        ctx.drawImage(img, 20, 20, 8, 12, 6, 9, 8, 12);
        if (isModern) ctx.drawImage(img, 20, 36, 8, 12, 6, 9, 8, 12);
        // Right arm (viewer's left)
        ctx.drawImage(img, 44, 20, armW, 12, leftArmX, 9, armW, 12);
        if (isModern) ctx.drawImage(img, 44, 36, armW, 12, leftArmX, 9, armW, 12);
        // Left arm (viewer's right)
        if (isModern) {
          ctx.drawImage(img, 36, 52, armW, 12, rightArmX, 9, armW, 12);
          ctx.drawImage(img, 52, 52, armW, 12, rightArmX, 9, armW, 12);
        } else {
          ctx.drawImage(img, 44, 20, armW, 12, rightArmX, 9, armW, 12);
        }
        // Legs
        ctx.drawImage(img, 4, 20, 4, 12, 6, 21, 4, 12);
        if (isModern) {
          ctx.drawImage(img, 4, 36, 4, 12, 6, 21, 4, 12);
          ctx.drawImage(img, 20, 52, 4, 12, 10, 21, 4, 12);
          ctx.drawImage(img, 4, 52, 4, 12, 10, 21, 4, 12);
        } else {
          ctx.drawImage(img, 4, 20, 4, 12, 10, 21, 4, 12);
        }
      } else {
        // Back view: Head + Hat
        ctx.drawImage(img, 24, 8, 8, 8, 6, 1, 8, 8);
        ctx.drawImage(img, 56, 8, 8, 8, 6, 1, 8, 8);
        // Body back
        ctx.drawImage(img, 32, 20, 8, 12, 6, 9, 8, 12);
        if (isModern) ctx.drawImage(img, 32, 36, 8, 12, 6, 9, 8, 12);
        // Arms back
        const backArmSrcX = isSlim ? 51 : 52;
        if (isModern) {
          ctx.drawImage(img, isSlim ? 43 : 44, 52, armW, 12, leftArmX, 9, armW, 12);
          ctx.drawImage(img, backArmSrcX, 20, armW, 12, rightArmX, 9, armW, 12);
        } else {
          ctx.drawImage(img, backArmSrcX, 20, armW, 12, leftArmX, 9, armW, 12);
          ctx.drawImage(img, backArmSrcX, 20, armW, 12, rightArmX, 9, armW, 12);
        }
        // Legs back
        ctx.drawImage(img, 12, 20, 4, 12, 10, 21, 4, 12);
        if (isModern) {
          ctx.drawImage(img, 28, 52, 4, 12, 6, 21, 4, 12);
        } else {
          ctx.drawImage(img, 12, 20, 4, 12, 6, 21, 4, 12);
        }
        drawCape();
      }
    };
    img.onerror = () => drawDefaultBody();
    img.src = src;
  }, [username, skinUrl, skinDataUrl, capeDataUrl, model, view]);

  return (
    <canvas
      ref={canvasRef}
      width={20}
      height={34}
      style={{ width: 100, height: 170 }}
      className="pixelated select-none"
      aria-label={username}
    />
  );
};

function shadeHex(hex: string, factor: number): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return hex;
  const r = Math.min(255, Math.max(0, Math.round(parseInt(clean.slice(0, 2), 16) * factor)));
  const g = Math.min(255, Math.max(0, Math.round(parseInt(clean.slice(2, 4), 16) * factor)));
  const b = Math.min(255, Math.max(0, Math.round(parseInt(clean.slice(4, 6), 16) * factor)));
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}

const LOADER_ACCENTS: Record<ModLoader, string> = {
  fabric: "#52b788",
  neoforge: "#d98a5b",
  forge: "#c8a962",
  quilt: "#63b3b8",
  vanilla: "#6fa36b",
};

interface IsoCubeProps {
  x: number;
  y: number;
  s?: number;
  top: string;
  left: string;
  right: string;
  stroke?: string;
  lift: number;
}

const IsoCube: React.FC<IsoCubeProps> = ({
  x,
  y,
  s = 22,
  top,
  left,
  right,
  lift,
  stroke = "rgba(237,237,237,0.08)",
}) => {
  const dx = s * 0.866;
  const dy = s * 0.5;
  const pTop = `${x},${y - s} ${x + dx},${y - dy} ${x},${y} ${x - dx},${y - dy}`;
  const pLeft = `${x - dx},${y - dy} ${x},${y} ${x},${y + s} ${x - dx},${y + dy}`;
  const pRight = `${x + dx},${y - dy} ${x},${y} ${x},${y + s} ${x + dx},${y + dy}`;
  return (
    <g style={{ "--lift": -lift + "px" } as React.CSSProperties} stroke={stroke} strokeWidth="0.75" strokeLinejoin="round">
      <polygon points={pTop} fill={top} />
      <polygon points={pLeft} fill={left} />
      <polygon points={pRight} fill={right} />
    </g>
  );
};

export const InstanceDiorama: React.FC<{
  loader: ModLoader;
  isRunning: boolean;
  accentColor?: string | null;
}> = ({ loader, isRunning, accentColor }) => {
  const accent = accentColor || LOADER_ACCENTS[loader];
  const p = {
    top: "#3a3d40",
    left: "#26282b",
    right: "#1c1d20",
    accentTop: accent,
    accentLeft: shadeHex(accent, 0.74),
    accentRight: shadeHex(accent, 0.52),
  };

  const s = 22;
  const dx = s * 0.866;
  const dy = s * 0.5;
  const cx = 104;
  const cy = 84;
  const iso = (gx: number, gy: number, gz: number) => ({
    x: cx + (gx - gy) * dx,
    y: cy + (gx + gy) * dy - gz * s,
  });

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
    { gx: -1, gy: -1, gz: 1 },
    { gx: 0, gy: -1, gz: 1, accent: true },
    { gx: 0, gy: 0, gz: 1, accent: true },
    { gx: -1, gy: 0, gz: 1 },
    { gx: 0, gy: -1, gz: 2, accent: true },
  ];

  return (
    <svg
      width="208"
      height="148"
      viewBox="0 0 208 148"
      fill="none"
      aria-hidden="true"
      className="instance-diorama select-none shrink-0"
    >
      <polygon
        points={`${cx},${cy - dy * 4.2} ${cx + dx * 4.2},${cy} ${cx},${cy + dy * 4.2} ${cx - dx * 4.2},${cy}`}
        fill="none"
        stroke="rgba(237,237,237,0.05)"
        strokeWidth="1"
      />
      {baseCubes.map((c, idx) => {
        const pos = iso(c.gx, c.gy, c.gz);
        return (
          <IsoCube
            lift={c.gz * 3 + 1}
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
