import React from "react";
import { Settings, Images } from "lucide-react";

export type MobileViewId = "gemini-canvas" | "settings";

interface MobileBottomNavProps {
  currentView: string;
  onViewChange: (view: MobileViewId) => void;
}

export default function MobileBottomNav({ currentView, onViewChange }: MobileBottomNavProps) {
  const navItems: Array<{
    id: MobileViewId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: "gemini-canvas",
      label: "الصور",
      icon: Images,
    },
    {
      id: "settings",
      label: "الإعدادات",
      icon: Settings,
    },
  ];

  return (
    <nav
      id="mobile-bottom-navigation"
      aria-label="التنقل الرئيسي للهواتف"
      className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-800/80 bg-slate-950/95 backdrop-blur-lg sm:hidden pb-[max(env(safe-area-inset-bottom),8px)] pt-1 px-4 shadow-2xl shadow-black/80"
    >
      <div className="flex items-center justify-around max-w-md mx-auto">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = currentView === item.id;

          return (
            <button
              key={item.id}
              id={`nav-tab-${item.id}`}
              type="button"
              onClick={() => onViewChange(item.id)}
              className={`relative flex min-h-[50px] flex-1 flex-col items-center justify-center gap-1 rounded-xl py-1 text-center transition-all duration-200 active:scale-95 cursor-pointer ${
                isActive
                  ? "text-emerald-400 font-bold"
                  : "text-slate-400 hover:text-slate-200 font-medium"
              }`}
            >
              {isActive && (
                <span className="absolute -top-1 h-0.5 w-10 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]" />
              )}

              <Icon
                className={`h-5 w-5 transition-transform duration-200 ${
                  isActive ? "scale-110 stroke-[2.4]" : "stroke-[1.8]"
                }`}
              />

              <span className="text-[11px] tracking-tight">{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
