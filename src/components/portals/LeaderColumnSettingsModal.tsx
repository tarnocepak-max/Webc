import React, { useState } from 'react';
import {
  RotateCcw,
  Sliders,
  ArrowUp,
  ArrowDown,
  GripVertical
} from 'lucide-react';
import { ResponsiveModal } from '../common/ResponsiveModal';

export interface ColumnConfig {
  id: string;
  label: string;
  visible: boolean;
  canHide?: boolean;
}

export const DEFAULT_LEADER_COLUMNS: ColumnConfig[] = [
  { id: 'checkbox', label: 'Pilih (Checkbox)', visible: true, canHide: false },
  { id: 'clusterName', label: 'Cluster', visible: true, canHide: true },
  { id: 'woNumber', label: 'WO Number', visible: true, canHide: false },
  { id: 'date', label: 'Tanggal WO', visible: true, canHide: true },
  { id: 'idCustomer', label: 'Customer ID', visible: true, canHide: true },
  { id: 'customerName', label: 'Nama Pelanggan', visible: true, canHide: true },
  { id: 'customerPhone', label: 'Kontak Pelanggan', visible: true, canHide: true },
  { id: 'area', label: 'Area', visible: true, canHide: true },
  { id: 'streetName', label: 'Alamat / Jalan', visible: true, canHide: true },
  { id: 'appointmentDate', label: 'Appointment Date', visible: true, canHide: true },
  { id: 'slotTime', label: 'Slot Waktu', visible: true, canHide: true },
  { id: 'contractor', label: 'Kontraktor', visible: true, canHide: true },
  { id: 'installer', label: 'Teknisi / Installer', visible: true, canHide: false },
  { id: 'status', label: 'Status WO', visible: true, canHide: false },
  { id: 'workStatus', label: 'Status Pekerjaan', visible: true, canHide: true },
  { id: 'checkInAt', label: 'Waktu Check-in', visible: true, canHide: true },
  { id: 'checkOutAt', label: 'Waktu Check-out', visible: true, canHide: true },
  { id: 'workDuration', label: 'Durasi Kerja', visible: true, canHide: true },
  { id: 'progress', label: 'Progres Pekerjaan', visible: true, canHide: true },
  { id: 'lastUpdate', label: 'Update Terakhir', visible: true, canHide: true },
  { id: 'action', label: 'Action / Aksi', visible: true, canHide: false }
];

interface LeaderColumnSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  columns: ColumnConfig[];
  onChangeColumns: (columns: ColumnConfig[]) => void;
  onReset: () => void;
}

export const LeaderColumnSettingsModal: React.FC<LeaderColumnSettingsModalProps> = ({
  isOpen,
  onClose,
  columns,
  onChangeColumns,
  onReset
}) => {
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);

  const toggleColumn = (id: string) => {
    const next = columns.map(col => {
      if (col.id === id && col.canHide !== false) {
        return { ...col, visible: !col.visible };
      }
      return col;
    });
    onChangeColumns(next);
  };

  const showAll = () => {
    onChangeColumns(columns.map(c => ({ ...c, visible: true })));
  };

  const moveColumn = (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= columns.length) return;

    const next = [...columns];
    const item = next[index];
    next[index] = next[targetIndex];
    next[targetIndex] = item;
    onChangeColumns(next);
  };

  const handleDragStart = (e: React.DragEvent, index: number) => {
    setDraggedIndex(index);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === index) return;

    const next = [...columns];
    const draggedItem = next[draggedIndex];
    next.splice(draggedIndex, 1);
    next.splice(index, 0, draggedItem);
    setDraggedIndex(index);
    onChangeColumns(next);
  };

  const handleDragEnd = () => {
    setDraggedIndex(null);
  };

  const visibleCount = columns.filter(c => c.visible).length;

  return (
    <ResponsiveModal
      isOpen={isOpen}
      onClose={onClose}
      title="Pengaturan & Urutan Kolom Tabel WO"
      subtitle="Centang untuk menampilkan/menyembunyikan, dan geser atau gunakan tombol ↑ ↓ untuk mengatur posisi urutan kolom."
      icon={<Sliders className="w-5 h-5 text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]" />}
      size="lg"
      mobileVariant="sheet"
      zIndexClass="z-60"
      headerExtra={
        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[var(--theme-primary-soft)] text-[var(--theme-primary-deep)] dark:bg-[#2E1B59] dark:text-[#DAB9FF] shrink-0">
          {visibleCount} / {columns.length} Aktif
        </span>
      }
      footer={
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 w-full text-xs">
          <span className="text-[11px] text-[var(--theme-text-muted)] dark:text-[#CEC0E8]">
            Urutan dan preferensi kolom tersimpan otomatis di profil Leader Anda
          </span>
          <button
            type="button"
            onClick={onClose}
            className="mj-btn-leader-primary min-h-[44px] sm:min-h-[40px] px-4 py-2 font-bold rounded-xl cursor-pointer shrink-0"
          >
            Terapkan &amp; Simpan
          </button>
        </div>
      }
    >
      <div className="space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--theme-border)] dark:border-[#35105E] text-[11px]">
          <span className="text-[var(--theme-text-muted)] dark:text-[#CEC0E8] font-medium">
            Daftar Kolom (Urut dari Kiri ke Kanan):
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={showAll}
              className="mj-btn-leader-neutral mj-btn-xs px-2.5 py-1 rounded-lg text-[11px] font-semibold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF] cursor-pointer"
            >
              Tampilkan Semua
            </button>
            <button
              type="button"
              onClick={onReset}
              className="mj-btn-leader-neutral mj-btn-xs px-2.5 py-1 rounded-lg text-[11px] font-semibold text-[var(--theme-text-muted)] dark:text-[#CEC0E8] flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Default</span>
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          {columns.map((col, index) => {
            const isLocked = col.canHide === false;
            const isFirst = index === 0;
            const isLast = index === columns.length - 1;

            return (
              <div
                key={col.id}
                draggable
                onDragStart={e => handleDragStart(e, index)}
                onDragOver={e => handleDragOver(e, index)}
                onDragEnd={handleDragEnd}
                className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border transition-all ${
                  draggedIndex === index
                    ? 'opacity-40 border-dashed border-[var(--theme-primary)] dark:border-[#A380FE]'
                    : col.visible
                    ? 'bg-[var(--theme-surface-soft)] dark:bg-[#160D29] border-[var(--theme-border)] dark:border-[#35105E] text-[var(--theme-text-primary)] dark:text-white font-medium'
                    : 'bg-[var(--theme-bg-secondary)]/60 dark:bg-[#120924]/50 border-[var(--theme-border)]/70 dark:border-[#2E1B59] text-[var(--theme-text-muted)] dark:text-[#9A8DB2]'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="cursor-grab text-[var(--theme-text-muted)] hover:text-[var(--theme-primary-deep)] dark:text-[#9A8DB2] dark:hover:text-[#DAB9FF] p-1 shrink-0"
                    title="Tarik untuk memindahkan urutan kolom"
                  >
                    <GripVertical className="w-3.5 h-3.5" />
                  </span>

                  <span className="w-5 text-center font-mono text-[10px] text-[var(--theme-text-muted)] dark:text-[#CEC0E8] font-bold shrink-0">
                    {index + 1}
                  </span>

                  <label className="flex items-center gap-2 cursor-pointer select-none min-w-0">
                    <input
                      type="checkbox"
                      checked={col.visible}
                      disabled={isLocked}
                      onChange={() => toggleColumn(col.id)}
                      className="w-4 h-4 accent-[var(--theme-primary)] dark:accent-[#58149C] rounded border-[var(--theme-border)] dark:border-[#4B386B] focus:ring-[var(--theme-primary)] dark:focus:ring-[#58149C] cursor-pointer shrink-0"
                    />
                    <span className={`text-xs truncate ${col.visible ? 'font-semibold' : 'line-through text-[var(--theme-text-muted)] dark:text-[#9A8DB2]'}`}>
                      {col.label}
                    </span>
                  </label>

                  {isLocked && (
                    <span className="text-[10px] text-[#9D661F] dark:text-amber-400 font-bold bg-[#FFF2D9] dark:bg-amber-950/60 border border-[#F2CF95] dark:border-amber-800 px-1.5 py-0.5 rounded shrink-0">
                      Wajib
                    </span>
                  )}
                </div>

                {/* Move Up / Down Buttons */}
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => moveColumn(index, 'up')}
                    disabled={isFirst}
                    className="mj-btn-icon-3d-leader w-9 h-9 sm:w-8 sm:h-8 cursor-pointer"
                    title="Pindahkan kolom ke atas / kiri"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveColumn(index, 'down')}
                    disabled={isLast}
                    className="mj-btn-icon-3d-leader w-9 h-9 sm:w-8 sm:h-8 cursor-pointer"
                    title="Pindahkan kolom ke bawah / kanan"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Stitch Live Preview: Urutan Kolom Aktif */}
        <div className="rounded-xl bg-[var(--theme-surface-soft)] dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
              PREVIEW URUTAN KOLOM AKTIF
            </span>
            <span className="font-mono text-[10px] font-bold text-[var(--theme-text-muted)] dark:text-[#CEC0E8]">
              {visibleCount} Kolom
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {columns
              .filter(c => c.visible)
              .map((col, idx) => (
                <span
                  key={col.id}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#FFFFFF] dark:bg-[#27104A] border border-[var(--theme-border)] dark:border-[#5B35B1] text-[10.5px] font-semibold text-[var(--theme-text-primary)] dark:text-[#E8DDFF] shadow-2xs"
                >
                  <span className="font-mono font-bold text-[var(--theme-primary-deep)] dark:text-[#DAB9FF]">
                    {idx + 1}.
                  </span>
                  <span>{col.label}</span>
                </span>
              ))}
          </div>
        </div>
      </div>
    </ResponsiveModal>
  );
};
