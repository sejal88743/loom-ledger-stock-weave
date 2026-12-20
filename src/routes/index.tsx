import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { ArrowRight, Boxes, FileSpreadsheet, Layers, ShieldCheck } from "lucide-react";

import { ERPProvider, useERP } from "@/contexts/ERPContext";
import { ERPErrorBoundary } from "@/components/erp/ErrorBoundary";
import { AppShell } from "@/components/erp/AppShell";
import { DashboardModule } from "@/components/erp/DashboardModule";
import { MastersModule } from "@/components/erp/MastersModule";
import { TradeModule } from "@/components/erp/TradeModule";
import { FinanceGSTModule } from "@/components/erp/FinanceGSTModule";
import { TextileOpsModule } from "@/components/erp/TextileOpsModule";
import { ToolsAdminModule } from "@/components/erp/ToolsAdminModule";
import { Button } from "@/components/ui/button";
import type { MenuModuleId } from "@/types/erp";

export const Route = createFileRoute("/")({
  component: Index,
});

function LoomLedgerApp() {
  const { authReady, user, workspace, loading, loginWithGoogle } = useERP();
  const [activeModule, setActiveModule] = useState<MenuModuleId>(() => {
    if (typeof window !== "undefined") {
      const saved = window.sessionStorage.getItem("ll_active_module");
      if (saved) return saved as MenuModuleId;
    }
    return "dashboard";
  });
  const [signingIn, setSigningIn] = useState(false);

  const handleSelectModule = (next: MenuModuleId) => {
    setActiveModule(next);
    if (typeof window !== "undefined") {
      window.sessionStorage.setItem("ll_active_module", next);
    }
  };

  if (!authReady || (user && !workspace && loading)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-foreground p-6">
        <div className="w-full max-w-sm space-y-3 text-center">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-md bg-primary text-primary-foreground font-semibold">
            LL
          </div>
          <div className="text-sm font-semibold">Loading LoomLedger Workspace...</div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div className="h-full w-1/2 animate-pulse bg-primary" />
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen flex-col justify-center bg-background text-foreground px-4 py-12">
        <div className="mx-auto w-full max-w-4xl grid grid-cols-1 md:grid-cols-2 gap-8 items-center">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-md bg-primary text-primary-foreground font-semibold text-sm">
                LL
              </span>
              <span className="text-lg font-semibold tracking-tight">LoomLedger</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
              Complete Textile ERP & Business Management
            </h1>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Manage yarn & fabric masters, purchase orders, GST invoicing, challans, weaver beams,
              taka production with auto average-wet calculations, double-entry accounting, and
              GSTR-2A/2B reconciliation across desktop and mobile.
            </p>
            <div className="grid grid-cols-2 gap-3 pt-2 text-xs text-muted-foreground">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-primary shrink-0" />
                <span>Beam & Taka Tracking</span>
              </div>
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="h-4 w-4 text-primary shrink-0" />
                <span>GSTR-1 / 2B / 3B Prep</span>
              </div>
              <div className="flex items-center gap-2">
                <Boxes className="h-4 w-4 text-primary shrink-0" />
                <span>Multi-Godown Stock</span>
              </div>
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-primary shrink-0" />
                <span>Offline + Cloud Sync</span>
              </div>
            </div>
          </div>

          <div className="rounded-xl border bg-card p-6 shadow-sm space-y-5">
            <div className="space-y-1">
              <h2 className="text-base font-semibold">Sign in to your Mill Workspace</h2>
              <p className="text-xs text-muted-foreground">
                Authenticated via Google so your ledgers, stock movements, and vouchers stay
                synchronized securely across all devices.
              </p>
            </div>
            <Button
              size="lg"
              className="w-full gap-2 text-sm"
              disabled={signingIn}
              onClick={() => {
                setSigningIn(true);
                void loginWithGoogle().finally(() => setSigningIn(false));
              }}
            >
              {signingIn ? "Connecting..." : "Continue with Google"}
              <ArrowRight className="h-4 w-4" />
            </Button>
            <p className="text-[11px] text-muted-foreground">
              Works offline with automatic IndexedDB persistence once signed in.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <AppShell activeModule={activeModule} onSelectModule={handleSelectModule}>
      {activeModule === "dashboard" && <DashboardModule onNavigate={handleSelectModule} />}
      {activeModule === "masters" && <MastersModule />}
      {(activeModule === "purchase" ||
        activeModule === "purchase_return" ||
        activeModule === "sales" ||
        activeModule === "sales_return" ||
        activeModule === "challan") && (
        <TradeModule mode={activeModule} onNavigate={handleSelectModule} />
      )}
      {(activeModule === "receipt" ||
        activeModule === "payment" ||
        activeModule === "accounts" ||
        activeModule === "gst") && <FinanceGSTModule mode={activeModule} />}
      {(activeModule === "beam" ||
        activeModule === "taka" ||
        activeModule === "stock" ||
        activeModule === "production" ||
        activeModule === "job_work" ||
        activeModule === "quality_control" ||
        activeModule === "dispatch") && <TextileOpsModule mode={activeModule} />}
      {(activeModule === "reports" ||
        activeModule === "barcode" ||
        activeModule === "documents" ||
        activeModule === "notifications" ||
        activeModule === "settings" ||
        activeModule === "backup") && (
        <ToolsAdminModule mode={activeModule} onNavigate={handleSelectModule} />
      )}
    </AppShell>
  );
}

function Index() {
  return (
    <ERPErrorBoundary>
      <ERPProvider>
        <LoomLedgerApp />
      </ERPProvider>
    </ERPErrorBoundary>
  );
}
