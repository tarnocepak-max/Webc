import React, { useState, useEffect } from 'react';
import { WifiOff, AlertTriangle } from 'lucide-react';
import { useOfflineSync } from '../../context/OfflineSyncContext';
import { useApp } from '../../context/AppContext';
import { NotificationSnackbar } from '../notification/NotificationSnackbar';
import { canAccessOfflineSyncCenter } from '../../services/offlineSyncEngineHelpers';

interface OfflineBannerProps {
  onOpenSyncCenter?: () => void;
}

export const OfflineBanner: React.FC<OfflineBannerProps> = ({ onOpenSyncCenter }) => {
  const {
    isOnline,
    isSyncing,
    activePendingCount,
    failedCount,
    syncVisualState,
    retryFailed,
    syncNow
  } = useOfflineSync();
  const { currentUser } = useApp();
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);

  const isSuperadmin = canAccessOfflineSyncCenter(currentUser?.role);
  const totalQueued = activePendingCount + failedCount;
  const isErrorState = syncVisualState.status === 'SYNC_ERROR';
  const isOfflineWithQueue = !isOnline && totalQueued > 0;

  const currentAlertKey = isErrorState
    ? `err_${failedCount}_${syncVisualState.connectivity}`
    : isOfflineWithQueue
    ? `off_${totalQueued}`
    : null;

  useEffect(() => {
    if (!currentAlertKey) {
      setDismissedKey(null);
    }
  }, [currentAlertKey]);

  if (!currentAlertKey || dismissedKey === currentAlertKey) {
    return null;
  }

  const handleRetry = async () => {
    if (failedCount > 0) {
      await retryFailed();
    } else {
      await syncNow('manual');
    }
  };

  if (isErrorState) {
    return (
      <NotificationSnackbar
        visible
        variant="danger"
        icon={<AlertTriangle className="w-4 h-4" />}
        title={
          failedCount > 0
            ? `${failedCount} data gagal disinkronkan`
            : 'Koneksi server terganggu'
        }
        description={syncVisualState.detail}
        action={{
          label: isSyncing ? 'Mengulang...' : 'Retry',
          disabled: isSyncing || !isOnline,
          onClick: handleRetry
        }}
        secondaryAction={
          isSuperadmin && onOpenSyncCenter
            ? { label: 'Sync Center', onClick: onOpenSyncCenter }
            : undefined
        }
        onDismiss={() => setDismissedKey(currentAlertKey)}
      />
    );
  }

  return (
    <NotificationSnackbar
      visible
      variant="warning"
      icon={<WifiOff className="w-4 h-4" />}
      title={`Offline · ${totalQueued} perubahan tersimpan lokal`}
      description="Akan disinkronkan otomatis di latar belakang saat koneksi kembali aktif."
      action={
        isOnline
          ? {
              label: isSyncing ? 'Sync...' : 'Sync',
              disabled: isSyncing,
              onClick: () => void syncNow('manual')
            }
          : isSuperadmin && onOpenSyncCenter
          ? {
              label: 'Sync Center',
              onClick: onOpenSyncCenter
            }
          : undefined
      }
      onDismiss={() => setDismissedKey(currentAlertKey)}
    />
  );
};
