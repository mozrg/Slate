import React from "react";
import { FileArchive, Layers, Package, Upload } from "lucide-react";
import type { Instance } from "../types";
import type { LocaleStrings } from "../i18n";

interface DragDropOverlayProps {
  t: LocaleStrings;
  visible: boolean;
  activeInstance: Instance | null;
  fileCount: number;
}

export const DragDropOverlay: React.FC<DragDropOverlayProps> = ({
  t,
  visible,
  activeInstance,
  fileCount,
}) => {
  if (!visible) return null;

  return (
    <div className="fixed inset-0 z-[80] bg-[#0f0f10]/82 backdrop-blur-[3px] flex items-center justify-center p-8 pointer-events-none animate-backdrop-in">
      <div className="w-full max-w-[460px] rounded-[18px] bg-[#19191b] border border-dashed border-[#4cc38a]/70 p-8 flex flex-col items-center text-center gap-4 animate-modal-in shadow-[0_20px_60px_rgba(0,0,0,0.6)]">
        <div className="w-12 h-12 rounded-[12px] bg-[#232325] border border-[rgba(237,237,237,0.1)] flex items-center justify-center text-[#4cc38a]">
          <Upload size={22} strokeWidth={1.5} />
        </div>

        <div className="flex flex-col gap-1">
          <h2 className="text-[18px] font-medium text-[#ededed]">
            {t.import.dropTitle}
          </h2>
          <p className="text-[13px] text-[#a1a1a6]">
            {activeInstance
              ? `${t.import.dropTarget}: ${activeInstance.name}`
              : t.import.dropModpackOnly}
            {fileCount > 0 ? ` · ${fileCount}` : ""}
          </p>
        </div>

        <div className="w-full grid grid-cols-3 gap-2 pt-2 text-[11px] font-mono-num text-[#85858b]">
          <div className="p-2.5 rounded-[8px] bg-[#141415] border border-[rgba(237,237,237,0.06)] flex flex-col items-center gap-1.5">
            <Package size={15} strokeWidth={1.5} className="text-[#a1a1a6]" />
            <span className="text-[#ededed]">.jar</span>
            <span>mods</span>
          </div>
          <div className="p-2.5 rounded-[8px] bg-[#141415] border border-[rgba(237,237,237,0.06)] flex flex-col items-center gap-1.5">
            <FileArchive size={15} strokeWidth={1.5} className="text-[#4cc38a]" />
            <span className="text-[#ededed]">.zip</span>
            <span>modpacks / packs</span>
          </div>
          <div className="p-2.5 rounded-[8px] bg-[#141415] border border-[rgba(237,237,237,0.06)] flex flex-col items-center gap-1.5">
            <Layers size={15} strokeWidth={1.5} className="text-[#4cc38a]" />
            <span className="text-[#ededed]">.mrpack</span>
            <span>instance</span>
          </div>
        </div>
      </div>
    </div>
  );
};
