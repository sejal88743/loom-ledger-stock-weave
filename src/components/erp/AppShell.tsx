import React, { useEffect, useState } from "react";
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  Bell,
  BookOpen,
  Boxes,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  DatabaseBackup,
  Factory,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PackageMinus,
  PackagePlus,
  QrCode,
  Receipt,
  Repeat,
  ScrollText,
  Settings,
  ShoppingBag,
  Sun,
  Users,
  X,
} from "lucide-react";

import { useERP } from "@/contexts/ERPContext";
import { PWAInstallButton } from "@/components/PWAInstallButton";
import { OfflineIndicator } from "@/components/OfflineIndicator";
import { Button } from "@/components/ui/button";
import type { MenuModuleId } from "@/types/erp";

interface NavItem {
  id: MenuModuleId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface NavGroup {
  key: string;
  label: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    key: "overview",
    label: "Overview",
    items: [{ id: "dashboard", label: "Dashboard", icon: LayoutDashboard }],
  },
  {
    key: "masters",
    label: "Master Data",
    items: [{ id: "masters", label: "Masters", icon: Users }],
  },
  {
    key: "trade",
    label: "Purchase & Sales",
    items: [
      { id: "purchase", label: "Purchase", icon: ShoppingBag },
      { id: "challan", label: "Challan", icon: FileText },
      { id: "sales", label: "Sales (Challan Bill)", icon: Receipt },
      { id: "purchase_return", label: "Purchase Return", icon: PackageMinus },
      { id: "sales_return", label: "Sales Return", icon: ArrowDownLeft },
    ],
  },
  {
    key: "finance",
    label: "Accounts & GST",
    items: [
      { id: "receipt", label: "Receipt Payment", icon: ArrowDownLeft },
      { id: "payment", label: "Pay Payment", icon: ArrowUpRight },
      { id: "accounts", label: "Accounts & Finance", icon: BookOpen },
      { id: "gst", label: "GST Management", icon: FileSpreadsheet },
    ],
  },
  {
    key: "manufacturing",
    label: "Textile Operations",
    items: [
      { id: "beam", label: "Beam Management", icon: Layers },
      { id: "taka", label: "Taka Management", icon: ScrollText },
      { id: "stock", label: "Stock & Inventory", icon: Boxes },
      { id: "production", label: "Production Management", icon: Factory },
      { id: "job_work", label: "Job Work Management", icon: Repeat },
      { id: "quality_control", label: "Quality Control", icon: ClipboardCheck },
    ],
  },
  {
    key: "analytics",
    label: "Reports & Tools",
    items: [
      { id: "reports", label: "Reports", icon: BarChart3 },
      { id: "barcode", label: "Barcode & Label", icon: QrCode },
      { id: "documents", label: "Document Management", icon: FolderArchive },
      { id: "notifications", label: "Notifications", icon: Bell },
    ],
  },
  {
    key: "system",
    label: "Administration",
    items: [
      { id: "settings", label: "Settings", icon: Settings },
      { id: "backup", label: "Backup & Restore", icon: DatabaseBackup },
    ],
  },
];

const MODULE_TITLES: Record<MenuModuleId, string> = {
  dashboard: "Dashboard",
  masters: "Masters",
  purchase: "Purchase",
  purchase_return: "Purchase Return",
  sales: "Sales",
  sales_return: "Sales Return",
  challan: "Challan",
  receipt: "Receipt Payment",
  payment: "Pay Payment",
  accounts: "Accounts & Finance",
  gst: "GST Management",
  beam: "Beam Management",
  taka: "Taka Management",
  stock: "Stock & Inventory",
  production: "Production Management",
  job_work: "Job Work Management",
  quality_control: "Quality Control",
  dispatch: "Transport & Dispatch",
  reports: "Reports",
  barcode: "Barcode & Label",
  documents: "Document Management",
  notifications: "Notifications",
  settings: "Settings",
  backup: "Backup & Restore",
};

interface AppShellProps {
  activeModule: MenuModuleId;
  onSelectModule: (id: MenuModuleId) => void;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({ activeModule, onSelectModule, children }) => {
  const { user, workspace, appPrefs, logoutUser, loadSampleMillData, masters } = useERP();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [dark, setDark] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const saved = typeof window !== "undefined" ? localStorage.getItem("ll_theme") : null;
    if (saved === "dark") {
      document.documentElement.classList.add("dark");
      setDark(true);
    }
  }, []);

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    if (next) {
      document.documentElement.classList.add("dark");
      localStorage.setItem("ll_theme", "dark");
    } else {
      document.documentElement.classList.remove("dark");
      localStorage.setItem("ll_theme", "light");
    }
  };

  const toggleGroup = (key: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const SidebarContent = (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex h-14 items-center justify-between border-b px-4">
        <button
          type="button"
          onClick={() => {
            onSelectModule("dashboard");
            setMobileOpen(false);
          }}
          className="flex items-center gap-2.5 text-left"
        >
          {appPrefs.logoDataUrl ? (
            <img
              src={appPrefs.logoDataUrl}
              alt="Company Logo"
              className="h-8 w-8 rounded-md object-contain border bg-white p-0.5 shrink-0"
            />
          ) : (
            <span className="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-primary-foreground font-semibold text-sm shrink-0">
              LL
            </span>
          )}
          <div className="min-w-0">
            <div className="text-sm font-semibold tracking-tight whitespace-nowrap truncate">
              LoomLedger
            </div>
            <div className="text-[11px] text-muted-foreground truncate max-w-[140px]">
              {workspace?.companyName || "Textile ERP"}
            </div>
          </div>
        </button>
        <button
          type="button"
          className="lg:hidden rounded-md p-1.5 hover:bg-accent"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-3">
        {NAV_GROUPS.map((group) => {
          const visibleItems = group.items.filter((item) => {
            if (item.id in appPrefs.enabledModules) {
              return (
                appPrefs.enabledModules[item.id as keyof typeof appPrefs.enabledModules] !== false
              );
            }
            return true;
          });
          if (visibleItems.length === 0) return null;
          const isCollapsed = !!collapsedGroups[group.key];
          return (
            <div key={group.key}>
              <button
                type="button"
                onClick={() => toggleGroup(group.key)}
                className="flex w-full items-center justify-between px-2 py-1 text-[11px] font-semibold tracking-wide text-muted-foreground hover:text-foreground"
              >
                <span>{group.label}</span>
                {isCollapsed ? (
                  <ChevronRight className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
              {!isCollapsed && (
                <div className="mt-1 space-y-0.5">
                  {visibleItems.map((item) => {
                    const Icon = item.icon;
                    const active = activeModule === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          onSelectModule(item.id);
                          setMobileOpen(false);
                        }}
                        className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? "bg-primary text-primary-foreground"
                            : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                        }`}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      <div className="border-t p-3 space-y-2">
        {masters.length === 0 && (
          <Button
            variant="secondary"
            size="sm"
            className="w-full justify-start gap-2 text-xs"
            onClick={() => void loadSampleMillData()}
          >
            <PackagePlus className="h-3.5 w-3.5" />
            Load Mill Sample Masters
          </Button>
        )}
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="min-w-0">
            <div className="text-xs font-medium truncate">
              {user?.displayName || user?.email || "Account"}
            </div>
            <div className="text-[11px] text-muted-foreground truncate">
              FY {workspace?.financialYear || "2026-2027"}
            </div>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => void logoutUser()}
            title="Sign out"
            className="h-8 w-8 shrink-0"
          >
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="app-shell-root flex min-h-screen bg-background text-foreground">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 border-r no-print sticky top-0 h-screen">
        {SidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden no-print">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 w-64 max-w-[80vw] border-r bg-sidebar h-full">
            {SidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col min-w-0">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b bg-card px-4 lg:px-6 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden shrink-0"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </Button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-muted-foreground hidden sm:inline whitespace-nowrap">
                {workspace?.companyName || "LoomLedger"}
              </span>
              <span className="text-muted-foreground hidden sm:inline">/</span>
              <h1 className="font-semibold text-foreground truncate">
                {MODULE_TITLES[activeModule]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />
            <Button
              variant="outline"
              size="sm"
              className="hidden sm:inline-flex gap-1.5 whitespace-nowrap shrink-0"
              onClick={() => onSelectModule("challan")}
            >
              <FileText className="h-3.5 w-3.5" />
              New Challan
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleTheme}
              title={dark ? "Switch to light mode" : "Switch to dark mode"}
              className="h-9 w-9 shrink-0"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto">{children}</main>
      </div>

      <OfflineIndicator />
    </div>
  );
};

export { Activity };
