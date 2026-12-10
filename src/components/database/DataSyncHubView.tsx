import React, { useEffect, useState } from 'react';
import { Database, FileSpreadsheet, RefreshCw, ShieldAlert } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { DatabaseSyncMonitoringView } from './DatabaseSyncMonitoringView';
import { OfflineSyncCenterView } from '../offline/OfflineSyncCenterView';
import { GoogleSheetsSyncView } from '../sheets/GoogleSheetsSyncView';

export type DataSyncTabKey = 'database_sync' | 'offline_sync' | 'sheets_sync';

interface DataSyncHubViewProps {
  initialTab?: DataSyncTabKey;
  onTabChange?: (tab: DataSyncTabKey) => void;
}

const SYNC_TABS: Array<{
  key: DataSyncTabKey;
  label: string;
  description: string;
  icon: React.ElementType;
}> = [
  {
    key: 'database_sync',
    label: 'Monitoring Sinkronisasi',
    description: 'Status koneksi database, latensi, dan riwayat sinkronisasi server',
    icon: RefreshCw
  },
  {
    key: 'offline_sync',
    label: 'Offline Sync Engine',
    description: 'Antrean sinkronisasi lokal, rekonsiliasi konflik, dan pemulihan',
    icon: Database
  },
  {
    key: 'sheets_sync',
    label: 'Google Sheets Sync',
    description: 'Integrasi spreadsheet Google Sheets, pull, dan push data WO',
    icon: FileSpreadsheet
  }
];

export const DataSyncHubView: React.FC<DataSyncHubViewProps> = ({
  initialTab = 'database_sync',
  onTabChange
}) => {
  const { currentUser } = useApp();
  const [activeTab, setActiveTab] = useState<DataSyncTabKey>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  if (currentUser?.role !== 'super_admin') {
    return (
      <div
        data-testid="data-sync-access-denied"
        className="card-3d-lavender rounded-2xl p-6 sm:p-8 border border-[#F3C5CA] dark:border-rose-900/70 text-center max-w-lg mx-auto space-y-3 my-8"
      >
        <div className="w-12 h-12 bg-[#FCE9EB] dark:bg-rose-950/60 text-[#9B2C37] dark:text-rose-300 rounded-2xl flex items-center justify-center mx-auto">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h3 className="font-display font-extrabold text-[var(--theme-text-primary)] dark:text-white text-base">
          Akses Ditolak: Sinkronisasi Data
        </h3>
        <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#CABDE8] leading-relaxed">
          Modul Sinkronisasi Data dilindungi dan hanya dapat diakses oleh peran <strong>super_admin</strong>.
        </p>
      </div>
    );
  }

  const handleSelectTab = (tab: DataSyncTabKey) => {
    setActiveTab(tab);
    onTabChange?.(tab);
  };

  return (
    <div className="space-y-4 sm:space-y-5" data-testid="data-sync-hub-view">
      <div className="card-3d-lavender rounded-2xl p-3 sm:p-4 border border-[var(--theme-border)] dark:border-[#35105E]/70">
        <div
          role="tablist"
          aria-label="Tab Sinkronisasi Data"
          className="grid grid-cols-1 sm:grid-cols-3 gap-2"
        >
          {SYNC_TABS.map(tab => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                data-testid={`data-sync-tab-${tab.key}`}
                onClick={() => handleSelectTab(tab.key)}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-left transition-all cursor-pointer border ${
                  isActive
                    ? 'bg-[var(--theme-primary-soft)] dark:bg-[#35105E] border-[var(--theme-primary)]/50 dark:border-[#A78BFA]/55 text-[var(--theme-primary-deep)] dark:text-white shadow-sm'
                    : 'bg-white/60 dark:bg-[#190E2F]/70 border-[var(--theme-border)] dark:border-[#35105E]/50 text-[var(--theme-text-secondary)] dark:text-[#CABDE8] hover:bg-[var(--theme-primary-soft)]/50 dark:hover:bg-[#2A1650]'
                }`}
              >
                <span
                  className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                    isActive
                      ? 'bg-[var(--theme-primary)] text-white dark:bg-[#7135B5]'
                      : 'bg-[var(--theme-bg)] dark:bg-[#241342] text-[var(--theme-primary-deep)] dark:text-[#C4B5FD]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-xs font-extrabold truncate">{tab.label}</span>
                  <span className="block text-[10.5px] opacity-80 truncate">{tab.description}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div role="tabpanel" aria-label={SYNC_TABS.find(t => t.key === activeTab)?.label}>
        {activeTab === 'database_sync' && <DatabaseSyncMonitoringView />}
        {activeTab === 'offline_sync' && <OfflineSyncCenterView />}
        {activeTab === 'sheets_sync' && <GoogleSheetsSyncView />}
      </div>
    </div>
  );
};
