import React from "react";
import { WifiOff } from "lucide-react";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-md border border-amber-600/30 bg-amber-600 px-3 py-1.5 text-xs font-medium text-white shadow-md no-print">
      <WifiOff className="h-3.5 w-3.5 shrink-0" />
      <span>Offline Mode — Changes queued locally and sync automatically</span>
    </div>
  );
};
