import React from "react";

export interface ToolOptionValues {
  resolution: string;
  toolModel: string;
  proactiveness: string;
}

export const DEFAULT_TOOL_OPTIONS: ToolOptionValues = {
  resolution: "1K",
  toolModel: "Nano Banana",
  proactiveness: "Low",
};

const RESOLUTIONS = [
  { id: "512px", label: "512px (سريع)" },
  { id: "1K", label: "1K (قياسية)" },
  { id: "2K", label: "2K (عالية)" },
  { id: "4K", label: "4K (أعلى جودة)" },
];
const MODELS = [
  { id: "Nano Banana", label: "Nano Banana" },
  { id: "Nano Banana 2", label: "Nano Banana 2" },
  { id: "Nano Banana Pro", label: "Nano Banana Pro" },
  { id: "Imagen 4", label: "Imagen 4" },
];
const PROACTIVENESS = [
  { id: "Low", label: "منخفضة (التزام صارم بالوصف)" },
  { id: "Medium", label: "متوسطة (متوازنة)" },
  { id: "High", label: "عالية (حرية إبداعية)" },
];

const STORAGE_KEY = "gemini-canvas-tool-options";

export function loadToolOptions(): ToolOptionValues {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    return {
      resolution: RESOLUTIONS.some((o) => o.id === raw.resolution) ? raw.resolution : DEFAULT_TOOL_OPTIONS.resolution,
      toolModel: MODELS.some((o) => o.id === raw.toolModel) ? raw.toolModel : DEFAULT_TOOL_OPTIONS.toolModel,
      proactiveness: PROACTIVENESS.some((o) => o.id === raw.proactiveness)
        ? raw.proactiveness
        : DEFAULT_TOOL_OPTIONS.proactiveness,
    };
  } catch {
    return { ...DEFAULT_TOOL_OPTIONS };
  }
}

export function saveToolOptions(values: ToolOptionValues): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(values));
  } catch {
    // ignore storage errors
  }
}

const selectClass =
  "w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 focus:border-emerald-400 focus:outline-none cursor-pointer";

export default function ToolOptionsPanel(props: {
  values: ToolOptionValues;
  onChange: (next: ToolOptionValues) => void;
  disabled?: boolean;
}) {
  const { values, onChange, disabled } = props;
  const set = (patch: Partial<ToolOptionValues>) => onChange({ ...values, ...patch });
  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5 space-y-3">
      <div>
        <h2 className="text-sm sm:text-base font-bold text-white">جودة الصورة والنموذج</h2>
        <p className="text-xs text-slate-400">نفس خيارات الأداة: الدقة، نموذج التوليد، ومدى حرية الذكاء الاصطناعي</p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <label className="space-y-1.5">
          <span className="block text-xs font-semibold text-slate-300">الجودة (الدقة)</span>
          <select
            className={selectClass}
            disabled={disabled}
            value={values.resolution}
            onChange={(e) => set({ resolution: e.target.value })}
          >
            {RESOLUTIONS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1.5">
          <span className="block text-xs font-semibold text-slate-300">نموذج التوليد</span>
          <select
            className={selectClass}
            disabled={disabled}
            value={values.toolModel}
            onChange={(e) => set({ toolModel: e.target.value })}
          >
            {MODELS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1.5">
          <span className="block text-xs font-semibold text-slate-300">حرية الذكاء الاصطناعي</span>
          <select
            className={selectClass}
            disabled={disabled}
            value={values.proactiveness}
            onChange={(e) => set({ proactiveness: e.target.value })}
          >
            {PROACTIVENESS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      </div>
    </section>
  );
}
