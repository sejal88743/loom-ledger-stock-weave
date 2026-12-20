import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";

import { ERPProvider } from "@/contexts/ERPContext";
import { ERPErrorBoundary } from "@/components/erp/ErrorBoundary";
import { AppShell } from "@/components/erp/AppShell";
import { DashboardModule } from "@/components/erp/DashboardModule";
import { MastersModule } from "@/components/erp/MastersModule";
import { TradeModule } from "@/components/erp/TradeModule";
import { FinanceGSTModule } from "@/components/erp/FinanceGSTModule";
import { TextileOpsModule } from "@/components/erp/TextileOpsModule";
import { StoreModule } from "@/components/erp/StoreModule";
import { ToolsAdminModule } from "@/components/erp/ToolsAdminModule";
import type { MenuModuleId } from "@/types/erp";

export const Route = createFileRoute("/")({
  component: Index,
});

function LoomLedgerApp() {
  const [activeModule, setActiveModule] = useState<MenuModuleId>("dashboard");

  useEffect(() => {
    const saved = window.sessionStorage.getItem("ll_active_module");
    if (saved) setActiveModule(saved as MenuModuleId);
  }, []);

  const handleSelectModule = (next: MenuModuleId) => {
    setActiveModule(next);
    if (typeof window !== "undefined") {
      window.sessionStorage.setItem("ll_active_module", next);
    }
  };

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
        activeModule === "quality_control" ||
        activeModule === "dispatch") && <TextileOpsModule mode={activeModule} />}
      {activeModule === "store" && <StoreModule />}
      {(activeModule === "reports" ||
        activeModule === "barcode" ||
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
