import React, { useMemo, useState, Suspense, lazy } from "react";
import Navbar from "./components/Navbar";
import MobileBottomNav from "./components/MobileBottomNav";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Loader2 } from "lucide-react";

const GeminiCanvasStudio = lazy(() => import("./components/gemini-canvas/GeminiCanvasStudio"));
const SettingsPage = lazy(() => import("./components/SettingsPage"));
const PublicImagesView = lazy(() => import("./components/gemini-canvas/PublicImagesView"));

export type ActiveView = "gemini-canvas" | "settings";

function getPublicShareTokenFromLocation(): string | null {
  if (typeof window === "undefined") return null;
  const pathMatch = window.location.pathname.match(/^\/share\/([A-Za-z0-9_-]{16,128})\/?$/);
  if (pathMatch && pathMatch[1]) {
    return pathMatch[1];
  }
  const params = new URLSearchParams(window.location.search);
  const queryToken = params.get("share");
  if (queryToken && /^[A-Za-z0-9_-]{16,128}$/.test(queryToken.trim())) {
    return queryToken.trim();
  }
  return null;
}

// Sleek loading fallback for view transitions
function ViewLoadingFallback() {
  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] w-full p-8 text-center select-none" dir="rtl">
      <div className="p-3.5 bg-emerald-500/10 rounded-2xl border border-emerald-500/20 mb-3 animate-pulse shadow-lg shadow-emerald-500/5">
        <Loader2 className="h-8 w-8 text-emerald-400 animate-spin" />
      </div>
      <span className="text-xs text-slate-400 font-bold">جاري التحميل...</span>
    </div>
  );
}

export default function App() {
  const [currentView, setCurrentView] = useState<ActiveView>("gemini-canvas");
  const publicShareToken = useMemo(() => getPublicShareTokenFromLocation(), []);

  if (publicShareToken) {
    return (
      <ErrorBoundary>
        <Suspense fallback={<ViewLoadingFallback />}>
          <PublicImagesView shareToken={publicShareToken} />
        </Suspense>
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-slate-950 font-sans text-slate-100 selection:bg-emerald-500/30 selection:text-emerald-300 flex flex-col">
        {/* Navigation header */}
        <Navbar
          currentView={currentView}
          onViewChange={(view: ActiveView) => {
            setCurrentView(view);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        />

        {/* Main Content Area */}
        <main className="flex-1 pb-24 sm:pb-12">
          <ErrorBoundary>
            <Suspense fallback={<ViewLoadingFallback />}>
              {currentView === "gemini-canvas" && (
                <GeminiCanvasStudio
                  onNavigateToSettings={() => {
                    setCurrentView("settings");
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                />
              )}

              {currentView === "settings" && <SettingsPage />}
            </Suspense>
          </ErrorBoundary>
        </main>

        {/* Mobile Bottom Navigation */}
        <MobileBottomNav
          currentView={currentView}
          onViewChange={(view: ActiveView) => {
            setCurrentView(view);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        />
      </div>
    </ErrorBoundary>
  );
}
