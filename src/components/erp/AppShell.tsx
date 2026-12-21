import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  Bell,
  BookOpen,
  Boxes,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Cloud,
  CloudOff,
  Copy,
  DatabaseBackup,
  Download,
  Factory,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  Layers,
  LayoutDashboard,
  Loader2,
  Menu,
  Moon,
  PackageMinus,
  PackagePlus,
  Pencil,
  Plus,
  QrCode,
  Receipt,
  RefreshCw,
  Repeat,
  ScrollText,
  Settings,
  ShoppingBag,
  Sun,
  Trash2,
  Users,
  Warehouse,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { useERP } from "@/contexts/ERPContext";
import { DIRECT_ACCESS_SQL, type SupabaseDiagnosticsResult } from "@/lib/supabase-sync";
import { PWAInstallButton } from "@/components/PWAInstallButton";
import { OfflineIndicator } from "@/components/OfflineIndicator";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { CompanyProfile, MenuModuleId } from "@/types/erp";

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
    items: [
      { id: "dashboard", label: "Dashboard", shortLabel: "Dashboard", icon: LayoutDashboard },
    ],
  },
  {
    key: "masters",
    label: "Masters",
    items: [{ id: "masters", label: "Masters", shortLabel: "Masters", icon: Users }],
  },
  {
    key: "trade",
    label: "Trading",
    items: [
      { id: "purchase", label: "Purchase", shortLabel: "Purchase", icon: ShoppingBag },
      { id: "challan", label: "Challans", shortLabel: "Challans", icon: FileText },
      { id: "sales", label: "Sales Bill", shortLabel: "Sales Bill", icon: Receipt },
      {
        id: "purchase_return",
        label: "Pur. Return",
        shortLabel: "Pur. Return",
        icon: PackageMinus,
      },
      { id: "sales_return", label: "Sales Ret.", shortLabel: "Sales Ret.", icon: ArrowDownLeft },
    ],
  },
  {
    key: "finance",
    label: "Accounts",
    items: [
      { id: "receipt", label: "Receipts", shortLabel: "Receipts", icon: ArrowDownLeft },
      { id: "payment", label: "Payments", shortLabel: "Payments", icon: ArrowUpRight },
      { id: "accounts", label: "Accounts", shortLabel: "Accounts", icon: BookOpen },
      { id: "gst", label: "GST Returns", shortLabel: "GST Returns", icon: FileSpreadsheet },
    ],
  },
  {
    key: "manufacturing",
    label: "Inventory",
    items: [
      { id: "beam", label: "Beam Stock", shortLabel: "Beam Stock", icon: Layers },
      { id: "taka", label: "Taka Stock", shortLabel: "Taka Stock", icon: ScrollText },
      { id: "stock", label: "Stock Book", shortLabel: "Stock Book", icon: Boxes },
      { id: "store", label: "Store Room", shortLabel: "Store Room", icon: Warehouse },
      { id: "production", label: "Production", shortLabel: "Production", icon: Factory },
      {
        id: "quality_control",
        label: "Quality QC",
        shortLabel: "Quality QC",
        icon: ClipboardCheck,
      },
    ],
  },
  {
    key: "analytics",
    label: "Reports",
    items: [
      { id: "reports", label: "Reports", shortLabel: "Reports", icon: BarChart3 },
      { id: "barcode", label: "QR Barcode", shortLabel: "QR Barcode", icon: QrCode },
      { id: "notifications", label: "Alerts Log", shortLabel: "Alerts Log", icon: Bell },
    ],
  },
  {
    key: "system",
    label: "System",
    items: [
      { id: "settings", label: "Settings", shortLabel: "Settings", icon: Settings },
      { id: "backup", label: "Backup Data", shortLabel: "Backup Data", icon: DatabaseBackup },
    ],
  },
];

const MODULE_TITLES: Record<MenuModuleId, string> = {
  dashboard: "Dashboard",
  masters: "Masters",
  purchase: "Purchase",
  purchase_return: "Pur. Return",
  sales: "Sales Bill",
  sales_return: "Sales Ret.",
  challan: "Challans",
  receipt: "Receipts",
  payment: "Payments",
  accounts: "Accounts",
  gst: "GST Returns",
  beam: "Beam Stock",
  taka: "Taka Stock",
  stock: "Stock Book",
  store: "Store Room",
  production: "Production",
  quality_control: "Quality QC",
  dispatch: "Dispatch",
  reports: "Reports",
  barcode: "QR Barcode",
  notifications: "Alerts Log",
  settings: "Settings",
  backup: "Backup Data",
};

const MODULE_COLORS: Record<MenuModuleId, { icon: string; active: string; soft: string }> = {
  dashboard: {
    icon: "text-blue-600 dark:text-blue-400",
    active: "bg-gradient-to-r from-blue-600 to-indigo-600 text-white border-blue-500",
    soft: "bg-blue-50/80 dark:bg-blue-950/35 border-blue-200/80 dark:border-blue-800/50",
  },
  masters: {
    icon: "text-violet-600 dark:text-violet-400",
    active: "bg-gradient-to-r from-violet-600 to-purple-600 text-white border-violet-500",
    soft: "bg-violet-50/80 dark:bg-violet-950/35 border-violet-200/80 dark:border-violet-800/50",
  },
  purchase: {
    icon: "text-emerald-600 dark:text-emerald-400",
    active: "bg-gradient-to-r from-emerald-600 to-teal-600 text-white border-emerald-500",
    soft: "bg-emerald-50/80 dark:bg-emerald-950/35 border-emerald-200/80 dark:border-emerald-800/50",
  },
  challan: {
    icon: "text-cyan-600 dark:text-cyan-400",
    active: "bg-gradient-to-r from-cyan-600 to-sky-600 text-white border-cyan-500",
    soft: "bg-cyan-50/80 dark:bg-cyan-950/35 border-cyan-200/80 dark:border-cyan-800/50",
  },
  sales: {
    icon: "text-pink-600 dark:text-pink-400",
    active: "bg-gradient-to-r from-pink-600 to-rose-600 text-white border-pink-500",
    soft: "bg-pink-50/80 dark:bg-pink-950/35 border-pink-200/80 dark:border-pink-800/50",
  },
  purchase_return: {
    icon: "text-orange-600 dark:text-orange-400",
    active: "bg-gradient-to-r from-orange-500 to-amber-600 text-white border-orange-400",
    soft: "bg-orange-50/80 dark:bg-orange-950/35 border-orange-200/80 dark:border-orange-800/50",
  },
  sales_return: {
    icon: "text-rose-600 dark:text-rose-400",
    active: "bg-gradient-to-r from-rose-600 to-red-600 text-white border-rose-500",
    soft: "bg-rose-50/80 dark:bg-rose-950/35 border-rose-200/80 dark:border-rose-800/50",
  },
  receipt: {
    icon: "text-green-600 dark:text-green-400",
    active: "bg-gradient-to-r from-green-600 to-emerald-600 text-white border-green-500",
    soft: "bg-green-50/80 dark:bg-green-950/35 border-green-200/80 dark:border-green-800/50",
  },
  payment: {
    icon: "text-red-600 dark:text-red-400",
    active: "bg-gradient-to-r from-red-600 to-rose-600 text-white border-red-500",
    soft: "bg-red-50/80 dark:bg-red-950/35 border-red-200/80 dark:border-red-800/50",
  },
  accounts: {
    icon: "text-indigo-600 dark:text-indigo-400",
    active: "bg-gradient-to-r from-indigo-600 to-blue-600 text-white border-indigo-500",
    soft: "bg-indigo-50/80 dark:bg-indigo-950/35 border-indigo-200/80 dark:border-indigo-800/50",
  },
  gst: {
    icon: "text-amber-600 dark:text-amber-400",
    active: "bg-gradient-to-r from-amber-500 to-orange-600 text-white border-amber-400",
    soft: "bg-amber-50/80 dark:bg-amber-950/35 border-amber-200/80 dark:border-amber-800/50",
  },
  beam: {
    icon: "text-fuchsia-600 dark:text-fuchsia-400",
    active: "bg-gradient-to-r from-fuchsia-600 to-pink-600 text-white border-fuchsia-500",
    soft: "bg-fuchsia-50/80 dark:bg-fuchsia-950/35 border-fuchsia-200/80 dark:border-fuchsia-800/50",
  },
  taka: {
    icon: "text-teal-600 dark:text-teal-400",
    active: "bg-gradient-to-r from-teal-600 to-cyan-600 text-white border-teal-500",
    soft: "bg-teal-50/80 dark:bg-teal-950/35 border-teal-200/80 dark:border-teal-800/50",
  },
  stock: {
    icon: "text-sky-600 dark:text-sky-400",
    active: "bg-gradient-to-r from-sky-600 to-blue-600 text-white border-sky-500",
    soft: "bg-sky-50/80 dark:bg-sky-950/35 border-sky-200/80 dark:border-sky-800/50",
  },
  store: {
    icon: "text-purple-600 dark:text-purple-400",
    active: "bg-gradient-to-r from-purple-600 to-indigo-600 text-white border-purple-500",
    soft: "bg-purple-50/80 dark:bg-purple-950/35 border-purple-200/80 dark:border-purple-800/50",
  },
  production: {
    icon: "text-blue-600 dark:text-blue-400",
    active: "bg-gradient-to-r from-blue-600 to-cyan-600 text-white border-blue-500",
    soft: "bg-blue-50/80 dark:bg-blue-950/35 border-blue-200/80 dark:border-blue-800/50",
  },
  quality_control: {
    icon: "text-emerald-600 dark:text-emerald-400",
    active: "bg-gradient-to-r from-emerald-600 to-green-600 text-white border-emerald-500",
    soft: "bg-emerald-50/80 dark:bg-emerald-950/35 border-emerald-200/80 dark:border-emerald-800/50",
  },
  dispatch: {
    icon: "text-orange-600 dark:text-orange-400",
    active: "bg-gradient-to-r from-orange-500 to-red-600 text-white border-orange-400",
    soft: "bg-orange-50/80 dark:bg-orange-950/35 border-orange-200/80 dark:border-orange-800/50",
  },
  reports: {
    icon: "text-indigo-600 dark:text-indigo-400",
    active: "bg-gradient-to-r from-indigo-600 to-violet-600 text-white border-indigo-500",
    soft: "bg-indigo-50/80 dark:bg-indigo-950/35 border-indigo-200/80 dark:border-indigo-800/50",
  },
  barcode: {
    icon: "text-cyan-600 dark:text-cyan-400",
    active: "bg-gradient-to-r from-cyan-600 to-teal-600 text-white border-cyan-500",
    soft: "bg-cyan-50/80 dark:bg-cyan-950/35 border-cyan-200/80 dark:border-cyan-800/50",
  },
  notifications: {
    icon: "text-amber-600 dark:text-amber-400",
    active: "bg-gradient-to-r from-amber-500 to-pink-600 text-white border-amber-400",
    soft: "bg-amber-50/80 dark:bg-amber-950/35 border-amber-200/80 dark:border-amber-800/50",
  },
  settings: {
    icon: "text-slate-600 dark:text-slate-300",
    active: "bg-gradient-to-r from-slate-700 to-indigo-700 text-white border-slate-600",
    soft: "bg-slate-100/80 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700",
  },
  backup: {
    icon: "text-teal-600 dark:text-teal-400",
    active: "bg-gradient-to-r from-teal-600 to-emerald-600 text-white border-teal-500",
    soft: "bg-teal-50/80 dark:bg-teal-950/35 border-teal-200/80 dark:border-teal-800/50",
  },
};

const MOBILE_CAT_COLORS: Record<string, { icon: string; active: string; soft: string }> = {
  dashboard: MODULE_COLORS.dashboard,
  masters: MODULE_COLORS.masters,
  trade: MODULE_COLORS.purchase,
  finance: MODULE_COLORS.accounts,
  stock: MODULE_COLORS.store,
  reports: MODULE_COLORS.reports,
  settings: MODULE_COLORS.settings,
  scan: MODULE_COLORS.barcode,
};

interface AppShellProps {
  activeModule: MenuModuleId;
  onSelectModule: (id: MenuModuleId) => void;
  children: React.ReactNode;
}

const MOBILE_CATEGORIES: Array<{
  key: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  items: NavItem[];
}> = [
  {
    key: "dashboard",
    label: "Dashboard",
    icon: LayoutDashboard,
    items: [
      { id: "dashboard", label: "Dashboard", shortLabel: "Dashboard", icon: LayoutDashboard },
    ],
  },
  {
    key: "masters",
    label: "Masters",
    icon: Users,
    items: [{ id: "masters", label: "Masters", shortLabel: "Masters", icon: Users }],
  },
  {
    key: "trade",
    label: "Trading",
    icon: ShoppingBag,
    items: [
      { id: "purchase", label: "Purchase", shortLabel: "Purchase", icon: ShoppingBag },
      { id: "challan", label: "Challans", shortLabel: "Challans", icon: FileText },
      { id: "sales", label: "Sales Bill", shortLabel: "Sales Bill", icon: Receipt },
      {
        id: "purchase_return",
        label: "Pur. Return",
        shortLabel: "Pur. Return",
        icon: PackageMinus,
      },
      { id: "sales_return", label: "Sales Ret.", shortLabel: "Sales Ret.", icon: ArrowDownLeft },
    ],
  },
  {
    key: "finance",
    label: "Accounts",
    icon: BookOpen,
    items: [
      { id: "receipt", label: "Receipts", shortLabel: "Receipts", icon: ArrowDownLeft },
      { id: "payment", label: "Payments", shortLabel: "Payments", icon: ArrowUpRight },
      { id: "accounts", label: "Accounts", shortLabel: "Accounts", icon: BookOpen },
      { id: "gst", label: "GST Returns", shortLabel: "GST Returns", icon: FileSpreadsheet },
    ],
  },
  {
    key: "stock",
    label: "Inventory",
    icon: Boxes,
    items: [
      { id: "beam", label: "Beam Stock", shortLabel: "Beam Stock", icon: Layers },
      { id: "taka", label: "Taka Stock", shortLabel: "Taka Stock", icon: ScrollText },
      { id: "stock", label: "Stock Book", shortLabel: "Stock Book", icon: Boxes },
      { id: "store", label: "Store Room", shortLabel: "Store Room", icon: Warehouse },
      { id: "production", label: "Production", shortLabel: "Production", icon: Factory },
      {
        id: "quality_control",
        label: "Quality QC",
        shortLabel: "Quality QC",
        icon: ClipboardCheck,
      },
    ],
  },
  {
    key: "reports",
    label: "Reports",
    icon: BarChart3,
    items: [
      { id: "reports", label: "Reports", shortLabel: "Reports", icon: BarChart3 },
      { id: "barcode", label: "QR Barcode", shortLabel: "QR Barcode", icon: QrCode },
      { id: "notifications", label: "Alerts Log", shortLabel: "Alerts Log", icon: Bell },
    ],
  },
  {
    key: "settings",
    label: "Settings",
    icon: Settings,
    items: [
      { id: "settings", label: "Settings", shortLabel: "Settings", icon: Settings },
      { id: "backup", label: "Backup Data", shortLabel: "Backup Data", icon: DatabaseBackup },
    ],
  },
  {
    key: "scan",
    label: "QR Scanner",
    icon: QrCode,
    items: [{ id: "taka", label: "QR Scanner", shortLabel: "QR Scanner", icon: QrCode }],
  },
];

export const AppShell: React.FC<AppShellProps> = ({ activeModule, onSelectModule, children }) => {
  const {
    workspace,
    companies,
    activeCompanyId,
    activeCompany,
    switchCompany,
    saveCompany,
    deleteCompany,
    cloudSync,
    connectDirectSupabase,
    runCloudDiagnostics,
    allVouchers,
    appPrefs,
    updateAppPrefs,
    loadSampleMillData,
    masters,
  } = useERP();
  const [cloudModalOpen, setCloudModalOpen] = useState(false);
  const [diagBusy, setDiagBusy] = useState(false);
  const [diagResult, setDiagResult] = useState<SupabaseDiagnosticsResult | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [activeMobileCategory, setActiveMobileCategory] = useState<string | null>(null);
  const [dark, setDark] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [companyModalOpen, setCompanyModalOpen] = useState(false);
  const [editingCompanyId, setEditingCompanyId] = useState<string | null>(null);
  const [companyForm, setCompanyForm] = useState({
    companyName: "",
    shortName: "",
    gstin: "",
    state: "Gujarat",
    stateCode: "24",
    financialYear: "2026-2027",
    phone: "",
    email: "",
    address: "",
    bankName: "",
    bankAccountNo: "",
    bankIfsc: "",
  });

  const openNewCompanyForm = () => {
    setEditingCompanyId(null);
    setCompanyForm({
      companyName: "",
      shortName: "",
      gstin: "",
      state: "Gujarat",
      stateCode: "24",
      financialYear: workspace?.financialYear || "2026-2027",
      phone: "",
      email: "",
      address: "",
      bankName: "",
      bankAccountNo: "",
      bankIfsc: "",
    });
    setCompanyModalOpen(true);
  };

  const openEditCompanyForm = (comp: CompanyProfile) => {
    setEditingCompanyId(comp.id);
    setCompanyForm({
      companyName: comp.companyName || "",
      shortName: comp.shortName || "",
      gstin: comp.gstin || "",
      state: comp.state || "Gujarat",
      stateCode: comp.stateCode || "24",
      financialYear: comp.financialYear || "2026-2027",
      phone: comp.phone || "",
      email: comp.email || "",
      address: comp.address || "",
      bankName: comp.bankName || "",
      bankAccountNo: comp.bankAccountNo || "",
      bankIfsc: comp.bankIfsc || "",
    });
    setCompanyModalOpen(true);
  };

  const handleSaveCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyForm.companyName.trim()) {
      toast.error("Company name is required");
      return;
    }
    try {
      await saveCompany(
        {
          ...(editingCompanyId ? { id: editingCompanyId } : {}),
          ...companyForm,
        },
        !editingCompanyId,
      );
      setEditingCompanyId(null);
      setCompanyForm({
        companyName: "",
        shortName: "",
        gstin: "",
        state: "Gujarat",
        stateCode: "24",
        financialYear: workspace?.financialYear || "2026-2027",
        phone: "",
        email: "",
        address: "",
        bankName: "",
        bankAccountNo: "",
        bankIfsc: "",
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save company");
    }
  };

  const handleDeleteCompany = async (comp: CompanyProfile) => {
    try {
      await deleteCompany(comp.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Cannot delete company");
    }
  };

  const defaultCompanyId = companies[0]?.id ?? activeCompanyId;

  useEffect(() => {
    const isDark = Boolean(appPrefs.darkMode);
    document.documentElement.classList.toggle("dark", isDark);
    setDark(isDark);
    document.documentElement.setAttribute("data-compact", appPrefs.compactMode ? "true" : "false");
  }, [appPrefs.darkMode, appPrefs.compactMode]);

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("ll_theme", next ? "dark" : "light");
    } catch {
      // Ignore storage restrictions
    }
    void updateAppPrefs({ darkMode: next }).catch(() => {
      // Theme still applies locally when not connected to Supabase
    });
  };

  const toggleGroup = (key: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const isModuleEnabled = (id: MenuModuleId) => {
    if (id in appPrefs.enabledModules) {
      return appPrefs.enabledModules[id as keyof typeof appPrefs.enabledModules] !== false;
    }
    return true;
  };

  const visibleMobileCategories = MOBILE_CATEGORIES.map((cat) => ({
    ...cat,
    items: cat.items.filter((item) => isModuleEnabled(item.id)),
  })).filter((cat) => cat.items.length > 0);

  const selectedMobileCat = visibleMobileCategories.find((c) => c.key === activeMobileCategory);

  const renderSidebar = (isMobileDrawer: boolean) => (
    <div
      className={`flex h-full flex-col bg-sidebar text-sidebar-foreground ${
        isMobileDrawer ? "" : "w-[114px]"
      }`}
    >
      <div
        className={`flex h-10 items-center justify-between border-b px-1 ${
          isMobileDrawer ? "" : "w-[110px]"
        }`}
      >
        <button
          type="button"
          onClick={() => {
            onSelectModule("dashboard");
            setMobileOpen(false);
          }}
          className="flex items-center gap-1 text-left"
        >
          {appPrefs.logoDataUrl ? (
            <img
              src={appPrefs.logoDataUrl}
              alt="Company Logo"
              className="h-7 w-7 rounded-md object-contain border bg-white p-0.5 shrink-0"
            />
          ) : (
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-gradient-to-br from-blue-600 via-violet-600 to-pink-600 text-white font-bold text-xs shrink-0 shadow-sm">
              LL
            </span>
          )}
          <div className="min-w-0">
            <div className="text-xs font-semibold tracking-tight whitespace-nowrap truncate">
              LoomLedger
            </div>
            <div className="text-[10px] text-muted-foreground truncate max-w-[140px]">
              {workspace?.companyName || "ERP"}
            </div>
          </div>
        </button>
        <button
          type="button"
          className="lg:hidden rounded-md p-1 hover:bg-accent"
          onClick={() => setMobileOpen(false)}
          aria-label="Close"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav
        className={`flex-1 overflow-y-auto p-1 space-y-0 ${isMobileDrawer ? "" : "w-[111.227px]"}`}
      >
        {NAV_GROUPS.map((group, groupIndex) => {
          const visibleItems = group.items.filter((item) => isModuleEnabled(item.id));
          if (visibleItems.length === 0) return null;
          const isCollapsed = !!collapsedGroups[group.key];
          const isFirstGroup = !isMobileDrawer && groupIndex === 0;
          return (
            <div key={group.key} className={isFirstGroup ? "w-[108.89px]" : undefined}>
              <button
                type="button"
                onClick={() => toggleGroup(group.key)}
                className={`flex items-center justify-between px-1 py-0.5 text-[11px] font-semibold tracking-wide text-muted-foreground hover:text-foreground ${
                  isFirstGroup ? "w-[107px]" : "w-full"
                }`}
              >
                <span>{group.label}</span>
                {isCollapsed ? (
                  <ChevronRight className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
              {!isCollapsed && (
                <div
                  className={isMobileDrawer ? "grid grid-cols-3 gap-1" : "flex flex-col gap-0.5"}
                >
                  {visibleItems.map((item, itemIndex) => {
                    const Icon = item.icon;
                    const active = activeModule === item.id;
                    const mc = MODULE_COLORS[item.id];
                    const isFirstItem = isFirstGroup && itemIndex === 0;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          onSelectModule(item.id);
                          setMobileOpen(false);
                        }}
                        className={
                          isMobileDrawer
                            ? `flex flex-col items-center justify-center gap-0.5 rounded-lg border px-1 py-1 text-[10px] font-semibold transition-all whitespace-nowrap ${
                                active
                                  ? `${mc.active} shadow-sm`
                                  : `${mc.soft} text-sidebar-foreground hover:brightness-95`
                              }`
                            : `flex ${
                                isFirstItem ? "w-[108px]" : "w-full"
                              } items-center gap-1.5 rounded-md px-1.5 py-1 text-xs font-semibold transition-all whitespace-nowrap border ${
                                active
                                  ? `${mc.active} shadow-sm`
                                  : "border-transparent text-sidebar-foreground hover:bg-indigo-50/80 dark:hover:bg-indigo-950/40"
                              }`
                        }
                        title={item.label}
                      >
                        <Icon
                          className={`h-3.5 w-3.5 shrink-0 ${active ? "text-white" : mc.icon}`}
                        />
                        <span className="truncate font-semibold">{item.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      <div className="border-t p-1 space-y-1">
        {masters.length === 0 && (
          <Button
            variant="secondary"
            size="sm"
            className="w-full justify-start gap-1 text-xs h-7"
            onClick={() =>
              void loadSampleMillData().catch((err) =>
                toast.error(err instanceof Error ? err.message : "Failed to load sample data"),
              )
            }
          >
            <PackagePlus className="h-3.5 w-3.5" />
            Sample
          </Button>
        )}
        <button
          type="button"
          onClick={() => {
            openNewCompanyForm();
            setMobileOpen(false);
          }}
          className="w-full rounded-md border bg-muted/40 hover:bg-accent px-1.5 py-1 text-left transition-colors"
          title="Switch or add company"
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-semibold truncate flex items-center gap-1">
              <Building2 className="h-3 w-3 shrink-0 text-primary" />
              {activeCompany.shortName || activeCompany.companyName || "LoomLedger"}
            </span>
            <span className="text-[9px] font-semibold text-primary shrink-0">
              {companies.length} Co
            </span>
          </div>
          <div className="text-[10px] text-muted-foreground truncate">
            FY {workspace?.financialYear || "2026-2027"} · Shared Stk/Prd
          </div>
        </button>
      </div>
    </div>
  );

  return (
    <div className="app-shell-root flex min-h-screen bg-background text-foreground">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[116px] shrink-0 border-r no-print sticky top-0 h-screen">
        {renderSidebar(false)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden no-print">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 w-72 max-w-[92vw] border-r bg-sidebar h-full">
            {renderSidebar(true)}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col min-w-0">
        <header className="sticky top-0 z-40 flex h-10 items-center justify-between gap-1 border-b border-indigo-200/80 dark:border-indigo-800/60 bg-gradient-to-r from-blue-50 via-violet-50 to-pink-50 dark:from-slate-900 dark:via-indigo-950/60 dark:to-purple-950/50 px-1 no-print">
          <div className="flex items-center gap-1 min-w-0">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden shrink-0 h-8 w-8 text-indigo-700 dark:text-indigo-300"
              onClick={() => {
                setActiveMobileCategory(null);
                setMobileOpen(true);
              }}
              aria-label="Menu"
            >
              <Menu className="h-4 w-4" />
            </Button>
            <div className="flex items-center gap-1 text-xs min-w-0">
              <span className="text-indigo-700/80 dark:text-indigo-300 hidden sm:inline whitespace-nowrap truncate max-w-[120px] font-medium">
                {workspace?.companyName || "LoomLedger"}
              </span>
              <span className="text-indigo-400 hidden sm:inline">/</span>
              <h1 className="font-bold bg-gradient-to-r from-blue-700 via-violet-700 to-pink-600 dark:from-blue-300 dark:via-violet-300 dark:to-pink-300 bg-clip-text text-transparent truncate">
                {MODULE_TITLES[activeModule]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <div className="flex items-center gap-0.5 rounded-md border border-indigo-200/90 dark:border-indigo-700/70 bg-background/90 px-1 h-7">
              <Building2 className="h-3 w-3 text-indigo-600 dark:text-indigo-300 shrink-0" />
              <select
                aria-label="Select Company"
                value={activeCompanyId}
                onChange={(e) => switchCompany(e.target.value)}
                className="h-6 max-w-[115px] sm:max-w-[175px] bg-transparent text-[11px] font-semibold text-foreground outline-none cursor-pointer truncate"
              >
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.shortName ? `${c.shortName} - ${c.companyName}` : c.companyName}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={openNewCompanyForm}
                title="Add or Manage Companies"
                className="ml-0.5 inline-flex h-5 items-center gap-0.5 rounded bg-primary/10 hover:bg-primary/20 px-1 text-[10px] font-semibold text-primary shrink-0"
              >
                <Plus className="h-3 w-3" />
                <span className="hidden sm:inline">Co</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => setCloudModalOpen(true)}
              title={
                cloudSync.error
                  ? `Supabase Error: ${cloudSync.error}`
                  : cloudSync.connected
                    ? cloudSync.realtimeLive
                      ? "Connected to Supabase (Red dot = Connected)"
                      : "Connected to Supabase — reconnecting real-time..."
                    : "Not connected to Supabase — Click to connect directly"
              }
              className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-[11px] font-medium shrink-0 transition-colors ${
                cloudSync.connected
                  ? "border-red-300 bg-red-50/90 text-red-700 dark:border-red-800 dark:bg-red-950/60 dark:text-red-300"
                  : cloudSync.error
                    ? "border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                    : "border-indigo-200/90 bg-background/90 text-muted-foreground hover:text-foreground dark:border-indigo-700/70"
              }`}
            >
              {cloudSync.syncing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
              ) : cloudSync.connected ? (
                <span
                  aria-label="Connected to Supabase"
                  className="relative flex h-2.5 w-2.5 shrink-0 items-center justify-center"
                >
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75" />
                  <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-600" />
                </span>
              ) : (
                <span
                  aria-label="Not connected to Supabase"
                  className="inline-flex h-2.5 w-2.5 rounded-full bg-slate-400/70 shrink-0"
                />
              )}
              <span className="text-[10px] sm:text-[11px] font-semibold whitespace-nowrap">
                {cloudSync.connected
                  ? cloudSync.syncing
                    ? "Saving"
                    : cloudSync.pendingCount > 0
                      ? `Sync (${cloudSync.pendingCount})`
                      : "Live"
                  : "Sync"}
              </span>
            </button>
            <PWAInstallButton />
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleTheme}
              title={dark ? "Light" : "Dark"}
              className="h-7 w-7 shrink-0 text-amber-600 dark:text-amber-300"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
          </div>
        </header>

        {/* Backdrop to close open mobile nav options tray */}
        {selectedMobileCat && selectedMobileCat.items.length > 1 && (
          <div
            className="fixed inset-0 z-20 bg-black/25 lg:hidden no-print"
            onClick={() => setActiveMobileCategory(null)}
          />
        )}

        {/* Mobile Category Navigation (4 options per row, unclipped options tray) */}
        <div className="lg:hidden sticky top-10 z-30 bg-card border-b border-indigo-200/80 dark:border-indigo-800/60 no-print shadow-xs overflow-x-clip">
          <div className="grid grid-cols-4 gap-1 p-1">
            {visibleMobileCategories.map((cat) => {
              const Icon = cat.icon;
              const isSelectedCategory = activeMobileCategory === cat.key;
              const isAnyItemActive = cat.items.some((i) => i.id === activeModule);
              const isSingle = cat.items.length === 1;
              const customLayoutClass =
                cat.key === "dashboard"
                  ? "px-1 py-1 w-[56.7059px] h-[24.3219px]"
                  : cat.key === "masters"
                    ? "pb-1 w-[62.7059px] pt-[1px] pl-0 pr-0 ml-[-35px]"
                    : cat.key === "trade"
                      ? "mr-[75px] mb-0 ml-[-63px] mt-0 pb-[4px] pr-0 pl-0 pt-[3px]"
                      : cat.key === "finance"
                        ? "px-1 py-1 w-[71.7204px]"
                        : cat.key === "settings"
                          ? "px-1 py-1 w-[64.7059px] mr-0 ml-[11px] mb-[31px] mt-[-31px]"
                          : "px-1 py-1";
              const catColor = MOBILE_CAT_COLORS[cat.key] ?? MODULE_COLORS.dashboard;
              const isCatHighlighted =
                isSelectedCategory || (isAnyItemActive && !activeMobileCategory);
              return (
                <button
                  key={cat.key}
                  type="button"
                  onClick={() => {
                    if (isSingle) {
                      onSelectModule(cat.items[0]!.id);
                      setActiveMobileCategory(null);
                    } else {
                      setActiveMobileCategory(isSelectedCategory ? null : cat.key);
                    }
                  }}
                  className={`flex items-center justify-center gap-1 rounded border text-[11px] font-semibold transition-all min-w-0 ${customLayoutClass} ${
                    isCatHighlighted
                      ? `${catColor.active} shadow-xs`
                      : `${catColor.soft} text-foreground hover:brightness-95`
                  }`}
                >
                  <Icon
                    className={`h-3.5 w-3.5 shrink-0 ${isCatHighlighted ? "text-white" : catColor.icon}`}
                  />
                  <span className="truncate">{cat.label}</span>
                  {!isSingle &&
                    (isSelectedCategory ? (
                      <ChevronDown className="h-3 w-3 shrink-0" />
                    ) : (
                      <ChevronRight className="h-3 w-3 shrink-0 opacity-70" />
                    ))}
                </button>
              );
            })}
          </div>

          {selectedMobileCat && selectedMobileCat.items.length > 1 && (
            <div className="border-t border-indigo-200/80 dark:border-indigo-800/60 bg-gradient-to-r from-indigo-50/90 via-purple-50/80 to-cyan-50/80 dark:from-slate-900 dark:via-indigo-950/70 dark:to-slate-900 p-1 text-popover-foreground">
              <div className="flex items-center justify-between px-1 pb-1">
                <span className="text-[10px] font-bold text-indigo-800 dark:text-indigo-200">
                  {selectedMobileCat.label}
                </span>
                <button
                  type="button"
                  onClick={() => setActiveMobileCategory(null)}
                  className="rounded p-0.5 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-100/80"
                  aria-label="Close options"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-4 gap-1">
                {selectedMobileCat.items.map((subItem) => {
                  const SubIcon = subItem.icon;
                  const subActive = activeModule === subItem.id;
                  const sc = MODULE_COLORS[subItem.id];
                  return (
                    <button
                      key={subItem.id}
                      type="button"
                      onClick={() => {
                        onSelectModule(subItem.id);
                        setActiveMobileCategory(null);
                      }}
                      className={`flex flex-col items-center justify-center gap-0.5 rounded border px-1 py-1 text-[11px] font-semibold transition-all min-w-0 ${
                        subActive
                          ? `${sc.active} shadow-xs`
                          : `${sc.soft} text-foreground hover:brightness-95`
                      }`}
                    >
                      <SubIcon
                        className={`h-3.5 w-3.5 shrink-0 ${subActive ? "text-white" : sc.icon}`}
                      />
                      <span className="truncate w-full text-center">{subItem.shortLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <main className="flex-1 p-1 max-w-[1600px] w-full mx-auto min-w-0 overflow-x-clip">
          {children}
        </main>
      </div>

      <Dialog open={companyModalOpen} onOpenChange={setCompanyModalOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Building2 className="h-4 w-4 text-primary" />
              Manage Companies ({companies.length})
            </DialogTitle>
            <DialogDescription className="text-xs">
              Sales, Purchase, Receipt, Payment, Challans, Returns &amp; Accounting are separate for
              each company. Stock &amp; Production (Beams, Takas, Yarn, Grey) are shared across all
              companies.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2 border rounded-md p-2 bg-muted/20 max-h-48 overflow-y-auto">
            {companies.map((comp) => {
              const isActive = comp.id === activeCompanyId;
              const vCount = allVouchers.filter(
                (v) => (v.companyId || defaultCompanyId) === comp.id,
              ).length;
              return (
                <div
                  key={comp.id}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-xs ${
                    isActive ? "border-primary bg-primary/5" : "bg-card"
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold flex items-center gap-1.5 flex-wrap">
                      <span className="truncate">{comp.companyName}</span>
                      {comp.shortName && (
                        <span className="rounded bg-muted px-1 py-0.5 text-[10px] font-mono">
                          {comp.shortName}
                        </span>
                      )}
                      {isActive && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-primary px-1.5 py-0.5 text-[10px] text-primary-foreground">
                          <Check className="h-2.5 w-2.5" /> Active
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-muted-foreground font-mono">
                      {comp.gstin || "No GSTIN"} · FY {comp.financialYear || "2026-2027"} · {vCount}{" "}
                      voucher(s)
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {!isActive && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 text-[11px]"
                        onClick={() => switchCompany(comp.id)}
                      >
                        Select
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7"
                      onClick={() => openEditCompanyForm(comp)}
                      title="Edit Company"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    {companies.length > 1 && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 text-destructive hover:text-destructive"
                        onClick={() => void handleDeleteCompany(comp)}
                        title="Delete Company"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <form onSubmit={handleSaveCompany} className="space-y-3 border-t pt-3">
            <div className="flex items-center justify-between">
              <div className="text-xs font-semibold">
                {editingCompanyId ? "Edit Selected Company" : "Add New Company"}
              </div>
              {editingCompanyId && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-6 text-[11px]"
                  onClick={openNewCompanyForm}
                >
                  + New Company
                </Button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="sm:col-span-2">
                <Label className="text-[11px]">Company Name *</Label>
                <Input
                  value={companyForm.companyName}
                  onChange={(e) => setCompanyForm((p) => ({ ...p, companyName: e.target.value }))}
                  placeholder="e.g. Shree Textile Pvt Ltd"
                  className="h-8 text-xs"
                  required
                />
              </div>
              <div>
                <Label className="text-[11px]">Short Name</Label>
                <Input
                  value={companyForm.shortName}
                  onChange={(e) => setCompanyForm((p) => ({ ...p, shortName: e.target.value }))}
                  placeholder="e.g. STPL"
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">GSTIN</Label>
                <Input
                  value={companyForm.gstin}
                  onChange={(e) =>
                    setCompanyForm((p) => ({ ...p, gstin: e.target.value.toUpperCase() }))
                  }
                  placeholder="24AAAAA0000A1Z5"
                  maxLength={15}
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div>
                <Label className="text-[11px]">State</Label>
                <Input
                  value={companyForm.state}
                  onChange={(e) => setCompanyForm((p) => ({ ...p, state: e.target.value }))}
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">State Code &amp; FY</Label>
                <div className="flex gap-1">
                  <Input
                    value={companyForm.stateCode}
                    onChange={(e) => setCompanyForm((p) => ({ ...p, stateCode: e.target.value }))}
                    placeholder="24"
                    className="h-8 w-16 text-xs font-mono"
                  />
                  <Input
                    value={companyForm.financialYear}
                    onChange={(e) =>
                      setCompanyForm((p) => ({ ...p, financialYear: e.target.value }))
                    }
                    placeholder="2026-2027"
                    className="h-8 flex-1 text-xs font-mono"
                  />
                </div>
              </div>
              <div>
                <Label className="text-[11px]">Phone</Label>
                <Input
                  value={companyForm.phone}
                  onChange={(e) => setCompanyForm((p) => ({ ...p, phone: e.target.value }))}
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">Email</Label>
                <Input
                  value={companyForm.email}
                  onChange={(e) => setCompanyForm((p) => ({ ...p, email: e.target.value }))}
                  className="h-8 text-xs"
                />
              </div>
              <div className="sm:col-span-2">
                <Label className="text-[11px]">Address</Label>
                <Input
                  value={companyForm.address}
                  onChange={(e) => setCompanyForm((p) => ({ ...p, address: e.target.value }))}
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">Bank Name</Label>
                <Input
                  value={companyForm.bankName}
                  onChange={(e) => setCompanyForm((p) => ({ ...p, bankName: e.target.value }))}
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <Label className="text-[11px]">Account No / IFSC</Label>
                <div className="flex gap-1">
                  <Input
                    value={companyForm.bankAccountNo}
                    onChange={(e) =>
                      setCompanyForm((p) => ({ ...p, bankAccountNo: e.target.value }))
                    }
                    placeholder="A/c No"
                    className="h-8 flex-1 text-xs font-mono"
                  />
                  <Input
                    value={companyForm.bankIfsc}
                    onChange={(e) =>
                      setCompanyForm((p) => ({ ...p, bankIfsc: e.target.value.toUpperCase() }))
                    }
                    placeholder="IFSC"
                    className="h-8 w-28 text-xs font-mono"
                  />
                </div>
              </div>
            </div>
            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setCompanyModalOpen(false)}
              >
                Close
              </Button>
              <Button type="submit" size="sm">
                {editingCompanyId ? "Update Company" : "Add & Switch Company"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Supabase Cloud Sync & Auth Dialog */}
      <Dialog open={cloudModalOpen} onOpenChange={setCloudModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Cloud className="h-4 w-4 text-primary" />
              Supabase Cloud Sync (Real-time)
            </DialogTitle>
            <DialogDescription className="text-xs">
              Sync all companies, vouchers, stock, beams, takas, and accounting entries live across
              devices using your Supabase database.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between rounded-md border bg-muted/40 p-2.5 gap-2">
              <div className="min-w-0">
                <div className="font-semibold flex items-center gap-1.5">
                  {cloudSync.connected ? (
                    <span className="inline-flex h-2.5 w-2.5 rounded-full bg-red-600 shrink-0" />
                  ) : (
                    <span className="inline-flex h-2.5 w-2.5 rounded-full bg-slate-400/70 shrink-0" />
                  )}
                  <span className="truncate">
                    {cloudSync.connected
                      ? "Connected directly to Supabase"
                      : cloudSync.configured
                        ? "Not connected — Direct connection"
                        : "Environment setup needed"}
                  </span>
                </div>
                <div className="text-[11px] text-muted-foreground">
                  {cloudSync.connected
                    ? cloudSync.pendingCount > 0
                      ? `${cloudSync.pendingCount} pending change(s) queued — syncing automatically...`
                      : cloudSync.realtimeLive
                        ? "Direct real-time sync active across all devices (No sign-in needed)"
                        : "Reconnecting real-time channel (auto-sync active)..."
                    : cloudSync.configured
                      ? `Direct workspace sync (${cloudSync.projectHost || "configured"}) — No sign-in required`
                      : "Set SUPABASE_URL & SUPABASE_PUBLISHABLE_KEY (or VITE_*) in Secrets/Env"}
                </div>
                {cloudSync.connected && cloudSync.lastSyncedAt && (
                  <div className="text-[10px] text-muted-foreground/80 mt-0.5">
                    Last synced: {new Date(cloudSync.lastSyncedAt).toLocaleTimeString()}
                  </div>
                )}
              </div>
              {cloudSync.syncing && (
                <Loader2 className="h-4 w-4 animate-spin text-primary shrink-0" />
              )}
            </div>

            {cloudSync.error && (
              <div className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-[11px] text-destructive">
                {cloudSync.error}
              </div>
            )}

            {!cloudSync.configured && (
              <div className="rounded-md border border-dashed p-3 space-y-2 text-[11px] text-muted-foreground">
                <p>
                  For security, API keys are configured in environment settings (never entered in
                  the browser). Add these variables and reload:
                </p>
                <div className="font-mono text-[10px] rounded bg-muted p-2 space-y-0.5 text-foreground">
                  <div>SUPABASE_URL (or VITE_SUPABASE_URL)</div>
                  <div>SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_PUBLISHABLE_KEY)</div>
                  <div>SUPABASE_SECRET_KEY (server only)</div>
                </div>
                <p>
                  Until then, your data continues saving safely in local browser storage so you can
                  keep working offline.
                </p>
              </div>
            )}

            {cloudSync.configured && !cloudSync.connected && (
              <div className="space-y-2">
                {cloudSync.error &&
                  (cloudSync.error.includes("42501") ||
                    cloudSync.error.toLowerCase().includes("rls")) && (
                    <div className="rounded-md border border-amber-300 bg-amber-50/80 dark:border-amber-800 dark:bg-amber-950/40 p-2.5 space-y-2 text-[11px]">
                      <div className="font-semibold text-amber-800 dark:text-amber-200">
                        1-Time Supabase Setup (Direct Access — No Login)
                      </div>
                      <p className="text-amber-700 dark:text-amber-300 leading-relaxed">
                        Run the Direct Access SQL once in your Supabase Dashboard → SQL Editor so
                        all devices connect directly with no email/password required.
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 text-[11px] gap-1.5 border-amber-400"
                        onClick={() => {
                          void navigator.clipboard
                            .writeText(DIRECT_ACCESS_SQL)
                            .then(() =>
                              toast.success(
                                "Direct Access SQL copied! Paste & Run in Supabase SQL Editor.",
                              ),
                            )
                            .catch(() => toast.error("Copy failed — download SQL script below."));
                        }}
                      >
                        <Copy className="h-3 w-3" /> Copy Direct Access SQL
                      </Button>
                    </div>
                  )}
                <Button
                  type="button"
                  size="sm"
                  disabled={cloudSync.syncing}
                  className="w-full h-8 text-xs gap-1.5"
                  onClick={() => void connectDirectSupabase(true)}
                >
                  {cloudSync.syncing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  Connect Directly to Supabase
                </Button>
              </div>
            )}

            {cloudSync.connected && (
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="rounded-md border border-emerald-200 bg-emerald-50/70 dark:border-emerald-900 dark:bg-emerald-950/40 px-2.5 py-2">
                  <div className="font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    Auto-Pull ON
                  </div>
                  <div className="text-[10px] text-emerald-700/80 dark:text-emerald-400/80 mt-0.5">
                    Real-time + auto refresh
                  </div>
                </div>
                <div className="rounded-md border border-emerald-200 bg-emerald-50/70 dark:border-emerald-900 dark:bg-emerald-950/40 px-2.5 py-2">
                  <div className="font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    Auto-Push ON
                  </div>
                  <div className="text-[10px] text-emerald-700/80 dark:text-emerald-400/80 mt-0.5">
                    Every save syncs live
                  </div>
                </div>
              </div>
            )}

            <div className="rounded-md border bg-muted/20 p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold">Connection & Table Diagnostics</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-6 px-2 text-[10px]"
                  disabled={diagBusy}
                  onClick={async () => {
                    setDiagBusy(true);
                    try {
                      const res = await runCloudDiagnostics();
                      setDiagResult(res);
                    } finally {
                      setDiagBusy(false);
                    }
                  }}
                >
                  {diagBusy && <Loader2 className="h-3 w-3 mr-1 animate-spin" />}
                  Check Connection
                </Button>
              </div>
              {diagResult && (
                <div className="space-y-1.5 text-[10px]">
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-muted-foreground">
                    <span>
                      Env:{" "}
                      <strong
                        className={diagResult.configured ? "text-emerald-600" : "text-destructive"}
                      >
                        {diagResult.configured ? diagResult.projectHost : "Missing"}
                      </strong>
                    </span>
                    <span>
                      Mode:{" "}
                      <strong className="text-emerald-600">Direct (No Sign-In Required)</strong>
                    </span>
                  </div>
                  {diagResult.summaryError && (
                    <div className="rounded bg-destructive/10 px-2 py-1 text-destructive">
                      {diagResult.summaryError}
                    </div>
                  )}
                  {diagResult.tables.length > 0 && (
                    <div className="grid grid-cols-2 gap-1 pt-0.5">
                      {diagResult.tables.map((t) => (
                        <div
                          key={t.table}
                          title={t.error || `${t.table}: ${t.count ?? 0} rows`}
                          className={`flex items-center justify-between rounded border px-1.5 py-0.5 font-mono ${
                            t.ok
                              ? "border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
                              : "border-red-200 bg-red-50/70 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
                          }`}
                        >
                          <span className="truncate">{t.table}</span>
                          {t.ok ? (
                            <span className="inline-flex items-center gap-0.5 shrink-0">
                              <CheckCircle2 className="h-3 w-3" />
                              {t.count ?? 0}
                            </span>
                          ) : (
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between border-t pt-2.5">
              <a
                href="/loomledger_supabase_schema.sql"
                download="loomledger_supabase_schema.sql"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
              >
                <Download className="h-3.5 w-3.5" /> Download SQL Setup Script
              </a>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                onClick={() => setCloudModalOpen(false)}
              >
                Close
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <OfflineIndicator />
    </div>
  );
};
