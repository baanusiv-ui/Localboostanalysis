import { Download, WifiOff } from 'lucide-react';
import { useNetworkStatus, usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { canInstall, installApp } = usePWAInstall();
  if (!canInstall) return null;

  return (
    <button
      type="button"
      onClick={() => void installApp()}
      title="Install Paanagam Intelligence"
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#D6A437]/60 bg-[#FFF8E7] text-[#3B261C] hover:bg-[#D6A437]/20 dark:bg-[#2C1E17] dark:text-[#FFF8E7] dark:border-[#D6A437]/50 dark:hover:bg-[#3B261C] text-xs font-medium transition-colors cursor-pointer min-h-[36px] ${
        compact ? 'px-2.5 py-1.5' : 'px-3 py-1.5'
      }`}
    >
      <Download className="w-3.5 h-3.5 text-[#C66A32] dark:text-[#D6A437] shrink-0" />
      <span>{compact ? 'Install' : 'Install App'}</span>
    </button>
  );
}

export function OfflineIndicator() {
  const isOnline = useNetworkStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="w-full bg-[#3B261C] text-[#FFF8E7] border-b border-[#D6A437]/40 px-4 py-2 text-xs flex items-center justify-center gap-2"
    >
      <WifiOff className="w-3.5 h-3.5 text-[#D6A437] shrink-0" />
      <span>
        Offline Mode — Cached Paanagam Intelligence views remain readable; queued actions will retry when back online.
      </span>
    </div>
  );
}
