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
  shortLabel: string;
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
    items: [{ id: "dashboard", label: "Dashboard", shortLabel: "Dash", icon: LayoutDashboard }],
  },
  {
    key: "masters",
    label: "Master Data",
    items: [{ id: "masters", label: "Masters", shortLabel: "Mast", icon: Users }],
  },
  {
    key: "trade",
    label: "Purchase & Sales",
    items: [
      { id: "purchase", label: "Purchase", shortLabel: "Pur", icon: ShoppingBag },
      { id: "challan", label: "Challan", shortLabel: "Chln", icon: FileText },
      { id: "sales", label: "Sales (Challan Bill)", shortLabel: "Sale", icon: Receipt },
      { id: "purchase_return", label: "Purchase Return", shortLabel: "P-Ret", icon: PackageMinus },
      { id: "sales_return", label: "Sales Return", shortLabel: "S-Ret", icon: ArrowDownLeft },
    ],
  },
  {
    key: "finance",
    label: "Accounts & GST",
    items: [
      { id: "receipt", label: "Receipt Payment", shortLabel: "Rcpt", icon: ArrowDownLeft },
      { id: "payment", label: "Pay Payment", shortLabel: "Pay", icon: ArrowUpRight },
      { id: "accounts", label: "Accounts & Finance", shortLabel: "Accts", icon: BookOpen },
      { id: "gst", label: "GST Management", shortLabel: "GST", icon: FileSpreadsheet },
    ],
  },
  {
    key: "manufacturing",
    label: "Textile Operations",
    items: [
      { id: "beam", label: "Beam Management", shortLabel: "Beam", icon: Layers },
      { id: "taka", label: "Taka Management", shortLabel: "Taka", icon: ScrollText },
      { id: "stock", label: "Stock & Inventory", shortLabel: "Stock", icon: Boxes },
      { id: "production", label: "Production Management", shortLabel: "Prod", icon: Factory },
      { id: "quality_control", label: "Quality Control", shortLabel: "QC", icon: ClipboardCheck },
    ],
  },
  {
    key: "analytics",
    label: "Reports & Tools",
    items: [
      { id: "reports", label: "Reports", shortLabel: "Rep", icon: BarChart3 },
      { id: "barcode", label: "Barcode & Label", shortLabel: "Scan", icon: QrCode },
      { id: "notifications", label: "Notifications", shortLabel: "Alert", icon: Bell },
    ],
  },
  {
    key: "system",
    label: "Administration",
    items: [
      { id: "settings", label: "Settings", shortLabel: "Set", icon: Settings },
      { id: "backup", label: "Backup & Restore", shortLabel: "Backup", icon: DatabaseBackup },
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
  quality_control: "Quality Control",
  dispatch: "Transport & Dispatch",
  reports: "Reports",
  barcode: "Barcode & Label",
  notifications: "Notifications",
  settings: "Settings",
  backup: "Backup & Restore",
};

interface AppShellProps {
  activeModule: MenuModuleId;
  onSelectModule: (id: MenuModuleId) => void;
  children: React.ReactNode;
}

const MOBILE_CATEGORIES = [
  {
    key: "dashboard",
    label: "Dash",
    icon: LayoutDashboard,
    items: [{ id: "dashboard", label: "Dashboard", icon: LayoutDashboard }],
  },
  {
    key: "masters",
    label: "Master",
    icon: Users,
    items: [{ id: "masters", label: "Masters", icon: Users }],
  },
  {
    key: "trade",
    label: "Pur / Sale",
    icon: ShoppingBag,
    items: [
      { id: "purchase", label: "Purchase", icon: ShoppingBag },
      { id: "challan", label: "Challan", icon: FileText },
      { id: "sales", label: "Sales", icon: Receipt },
      { id: "purchase_return", label: "Purchase Return", icon: PackageMinus },
      { id: "sales_return", label: "Sales Return", icon: ArrowDownLeft },
    ],
  },
  {
    key: "stock",
    label: "Stock",
    icon: Boxes,
    items: [
      { id: "beam", label: "Beam Management", icon: Layers },
      { id: "taka", label: "Taka Management", icon: ScrollText },
      { id: "stock", label: "Stock & Inventory", icon: Boxes },
      { id: "production", label: "Production", icon: Factory },
      { id: "quality_control", label: "Quality Control", icon: ClipboardCheck },
    ],
  },
  {
    key: "reports",
    label: "Report",
    icon: BarChart3,
    items: [
      { id: "reports", label: "Reports", icon: BarChart3 },
      { id: "barcode", label: "Barcode & Label", icon: QrCode },
      { id: "notifications", label: "Notifications", icon: Bell },
    ],
  },
  {
    key: "settings",
    label: "Settings",
    icon: Settings,
    items: [
      { id: "settings", label: "Settings", icon: Settings },
      { id: "backup", label: "Backup & Restore", icon: DatabaseBackup },
    ],
  },
];

export const AppShell: React.FC<AppShellProps> = ({ activeModule, onSelectModule, children }) => {
  const { workspace, appPrefs, loadSampleMillData, masters } = useERP();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [activeMobileCategory, setActiveMobileCategory] = useState<string | null>(null);
  const [dark, setDark] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const saved = typeof window !== "undefined" ? localStorage.getItem("ll_theme") : null;
    if (saved === "dark") {
      document.documentElement.classList.add("dark");
      setDark(true);
    }
    document.documentElement.setAttribute("data-compact", "true");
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

      <nav className="flex-1 overflow-y-auto px-2 py-3 space-y-2">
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
                        className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? "bg-primary text-primary-foreground"
                            : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                        }`}
                        title={item.label}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="truncate font-semibold">{item.shortLabel}</span>
                        <span className="text-[10px] opacity-70 truncate ml-auto hidden sm:inline">
                          {item.label}
                        </span>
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
        <div className="px-1">
          <div className="text-xs font-medium truncate">
            {workspace?.companyName || "LoomLedger"}
          </div>
          <div className="text-[11px] text-muted-foreground truncate">
            FY {workspace?.financialYear || "2026-2027"}
          </div>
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
          <aside className="relative z-10 w-64 max-w-[85vw] border-r bg-sidebar h-full">
            {SidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col min-w-0">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b bg-card px-3 lg:px-6 no-print">
          <div className="flex items-center gap-2 min-w-0">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden shrink-0 h-9 w-9"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </Button>
            <div className="flex items-center gap-1.5 text-xs sm:text-sm min-w-0">
              <span className="text-muted-foreground hidden sm:inline whitespace-nowrap truncate max-w-[120px]">
                {workspace?.companyName || "LoomLedger"}
              </span>
              <span className="text-muted-foreground hidden sm:inline">/</span>
              <h1 className="font-semibold text-foreground truncate">
                {MODULE_TITLES[activeModule]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              variant="default"
              size="sm"
              className="lg:hidden h-8 px-2.5 text-xs gap-1.5 bg-primary text-primary-foreground font-semibold"
              onClick={() => onSelectModule("taka")}
            >
              <QrCode className="h-3.5 w-3.5" />
              Scan & Add
            </Button>
            <PWAInstallButton />
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleTheme}
              title={dark ? "Switch to light mode" : "Switch to dark mode"}
              className="h-8 w-8 shrink-0"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
          </div>
        </header>

        {/* Mobile Category Top Bar */}
        <div className="lg:hidden sticky top-14 z-20 bg-card border-b px-2 py-1.5 flex items-center justify-around gap-1 overflow-x-auto no-print shadow-xs">
          {MOBILE_CATEGORIES.map((cat) => {
            const Icon = cat.icon;
            const isSelectedCategory = activeMobileCategory === cat.key;
            const isAnyItemActive = cat.items.some((i) => i.id === activeModule);
            return (
              <div key={cat.key} className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (cat.items.length === 1) {
                      onSelectModule(cat.items[0]!.id);
                      setActiveMobileCategory(null);
                    } else {
                      setActiveMobileCategory(isSelectedCategory ? null : cat.key);
                    }
                  }}
                  className={`flex flex-col items-center justify-center px-2 py-1 rounded-md text-[10px] font-medium transition-colors ${
                    isAnyItemActive || isSelectedCategory
                      ? "bg-primary text-primary-foreground font-bold"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground"
                  }`}
                >
                  <Icon className="h-4 w-4 mb-0.5 shrink-0" />
                  <span className="whitespace-nowrap">{cat.label}</span>
                </button>

                {isSelectedCategory && cat.items.length > 1 && (
                  <div className="absolute left-0 mt-1 w-48 rounded-md border bg-popover p-1 shadow-lg z-50 text-popover-foreground space-y-0.5">
                    <div className="px-2 py-1 text-[10px] font-semibold text-muted-foreground border-b mb-1">
                      {cat.label} Options
                    </div>
                    {cat.items.map((subItem) => {
                      const SubIcon = subItem.icon;
                      const subActive = activeModule === subItem.id;
                      return (
                        <button
                          key={subItem.id}
                          type="button"
                          onClick={() => {
                            onSelectModule(subItem.id);
                            setActiveMobileCategory(null);
                          }}
                          className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-xs transition-colors ${
                            subActive
                              ? "bg-primary text-primary-foreground font-semibold"
                              : "hover:bg-accent"
                          }`}
                        >
                          <SubIcon className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{subItem.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <main className="flex-1 p-2 sm:p-4 lg:p-6 max-w-[1600px] w-full mx-auto">{children}</main>
      </div>

      {/* Mobile Floating Scan & Add Button */}
      <div className="fixed bottom-4 right-4 z-40 lg:hidden">
        <Button
          size="default"
          className="rounded-full shadow-xl bg-primary text-primary-foreground px-4 h-12 gap-2 text-xs font-bold"
          onClick={() => onSelectModule("taka")}
        >
          <QrCode className="h-4 w-4" />
          Scan & Add Taka/Stock
        </Button>
      </div>

      <OfflineIndicator />
    </div>
  );
};

export { Activity };
