import React, { useState } from 'react';
import { useNavigation } from '../../context/NavigationContext';
import { useApp } from '../../context/AppContext';
import { NavigationIcon, AVAILABLE_ICON_NAMES } from '../common/NavigationIcon';
import { NavigationCategory } from '../../types/navigation';
import { ResponsiveModal } from '../common/ResponsiveModal';
import { useToast } from '../../context/ToastContext';
import {
  Save,
  RotateCcw,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Eye,
  EyeOff,
  GripVertical,
  X,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  FolderTree,
  FolderPlus,
  Layers,
  Sparkles,
  Search,
  LayoutDashboard,
  ShieldAlert
} from 'lucide-react';

export const NavigationManagementView: React.FC = () => {
  const { currentUser } = useApp();
  const { toast } = useToast();
  const {
    draftConfig,
    isDraftDirty,
    isSaving,
    isCloudSyncing,
    cloudSyncStatus,
    lastSyncTime,

    updateCategoryInDraft,
    addCategoryToDraft,
    deleteCategoryFromDraft,
    moveCategoryInDraft,
    reorderCategoriesInDraft,

    updateStandaloneMenuInDraft,
    moveStandaloneMenuInDraft,
    deleteStandaloneMenuFromDraft,
    reorderStandaloneMenusInDraft,

    updateSubmenuInDraft,
    addSubmenuToDraft,
    deleteSubmenuFromDraft,
    moveSubmenuInDraft,
    moveSubmenuToCategoryInDraft,
    reorderSubmenuInCategoryInDraft,

    updateAccordionSettingsInDraft,

    saveChangesToSupabase,
    cancelChanges,
    resetToDefaultConfig
  } = useNavigation();

  // Active section inside the manager
  const [activeSection, setActiveSection] = useState<'standalone' | 'categories' | 'submenus' | 'settings'>('standalone');

  // Modals & form state
  const [showAddCategoryModal, setShowAddCategoryModal] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatIcon, setNewCatIcon] = useState('FolderTree');
  const [newCatMode, setNewCatMode] = useState<'accordion' | 'static'>('accordion');

  const [showAddSubmenuModal, setShowAddSubmenuModal] = useState(false);
  const [newSubName, setNewSubName] = useState('');
  const [newSubId, setNewSubId] = useState('');
  const [newSubCatId, setNewSubCatId] = useState('');
  const [newSubIcon, setNewSubIcon] = useState('FileSpreadsheet');

  // Delete Category confirmation modal
  const [categoryToDelete, setCategoryToDelete] = useState<NavigationCategory | null>(null);
  const [submenusActionOnDelete, setSubmenusActionOnDelete] = useState<'move_to_tambahan' | 'disable'>('move_to_tambahan');

  // Confirmation modal replacing native confirm()
  const [confirmDialog, setConfirmDialog] = useState<
    | { type: 'reset' }
    | { type: 'delete_standalone'; id: string; name: string }
    | { type: 'delete_submenu'; id: string; name: string }
    | null
  >(null);

  // Icon picker state
  const [iconPickerTarget, setIconPickerTarget] = useState<{
    type: 'category' | 'standalone' | 'submenu';
    id: string;
  } | null>(null);
  const [iconSearchQuery, setIconSearchQuery] = useState('');

  // Drag and Drop state
  const [draggedItem, setDraggedItem] = useState<{
    type: 'category' | 'standalone' | 'submenu';
    id: string;
    index: number;
    categoryId?: string;
  } | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [dragOverCategory, setDragOverCategory] = useState<string | null>(null);

  // Security check: Only Superadmin can modify navigation
  if (currentUser.role !== 'super_admin') {
    return (
      <div className="bg-white/95 dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] rounded-2xl p-8 text-center max-w-lg mx-auto space-y-4 my-8 shadow-xl">
        <div className="w-12 h-12 bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 rounded-full flex items-center justify-center mx-auto border border-rose-200 dark:border-rose-500/30">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h3 className="font-bold text-[var(--theme-text-primary)] dark:text-white text-base">
          Akses Dibatasi: Otoritas Navigation Management
        </h3>
        <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#D8B4FE]/80 leading-relaxed">
          Pengaturan susunan menu, accordion kategori, dan menu mandiri dilindungi dan hanya dapat dikonfigurasi oleh <strong>Super Admin</strong>.
        </p>
      </div>
    );
  }

  // Handle Save
  const handleSave = async () => {
    await saveChangesToSupabase(currentUser.name || 'Super Admin');
  };

  // Handle Reset Default
  const handleReset = () => {
    setConfirmDialog({ type: 'reset' });
  };

  const executeConfirmDialog = async () => {
    if (!confirmDialog) return;
    const action = confirmDialog;
    setConfirmDialog(null);
    if (action.type === 'reset') {
      await resetToDefaultConfig(currentUser.name || 'Super Admin');
      toast.success('Konfigurasi navigasi dikembalikan ke standar awal.', 'Reset Navigasi');
    } else if (action.type === 'delete_standalone') {
      deleteStandaloneMenuFromDraft(action.id);
      toast.success(`Menu mandiri "${action.name}" dihapus dari draft.`, 'Draft Diperbarui');
    } else if (action.type === 'delete_submenu') {
      deleteSubmenuFromDraft(action.id);
      toast.success(`Submenu "${action.name}" dihapus dari draft.`, 'Draft Diperbarui');
    }
  };

  // Drag and Drop Handlers for Standalone Menus
  const handleStandaloneDragStart = (e: React.DragEvent, id: string, index: number) => {
    e.dataTransfer.setData('text/plain', id);
    setDraggedItem({ type: 'standalone', id, index });
  };

  const handleStandaloneDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    setDragOverIndex(index);
  };

  const handleStandaloneDrop = (e: React.DragEvent, dropIndex: number) => {
    e.preventDefault();
    if (draggedItem && draggedItem.type === 'standalone' && draggedItem.index !== dropIndex) {
      reorderStandaloneMenusInDraft(draggedItem.index, dropIndex);
    }
    setDraggedItem(null);
    setDragOverIndex(null);
  };

  // Drag and Drop Handlers for Categories
  const handleCategoryDragStart = (e: React.DragEvent, id: string, index: number) => {
    e.dataTransfer.setData('text/plain', id);
    setDraggedItem({ type: 'category', id, index });
  };

  const handleCategoryDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    setDragOverIndex(index);
  };

  const handleCategoryDrop = (e: React.DragEvent, dropIndex: number) => {
    e.preventDefault();
    if (draggedItem && draggedItem.type === 'category' && draggedItem.index !== dropIndex) {
      reorderCategoriesInDraft(draggedItem.index, dropIndex);
    }
    setDraggedItem(null);
    setDragOverIndex(null);
  };

  // Drag and Drop Handlers for Submenus
  const handleSubmenuDragStart = (e: React.DragEvent, id: string, index: number, categoryId: string) => {
    e.dataTransfer.setData('text/plain', id);
    setDraggedItem({ type: 'submenu', id, index, categoryId });
  };

  const handleSubmenuDragOver = (e: React.DragEvent, index: number, categoryId: string) => {
    e.preventDefault();
    setDragOverIndex(index);
    setDragOverCategory(categoryId);
  };

  const handleSubmenuDrop = (e: React.DragEvent, dropIndex: number, targetCategoryId: string) => {
    e.preventDefault();
    if (draggedItem && draggedItem.type === 'submenu') {
      if (draggedItem.categoryId === targetCategoryId) {
        // Reordering within the same category
        if (draggedItem.index !== dropIndex) {
          reorderSubmenuInCategoryInDraft(targetCategoryId, draggedItem.index, dropIndex);
        }
      } else {
        // Moving across categories via drag & drop!
        moveSubmenuToCategoryInDraft(draggedItem.id, targetCategoryId);
      }
    }
    setDraggedItem(null);
    setDragOverIndex(null);
    setDragOverCategory(null);
  };

  // Handle Add Category
  const handleAddCategorySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = addCategoryToDraft(newCatName, newCatIcon, newCatMode);
    if (res.success) {
      setNewCatName('');
      setShowAddCategoryModal(false);
    } else {
      toast.error(res.error || 'Gagal menambah kategori.', 'Validasi Kategori');
    }
  };

  // Handle Add Submenu
  const handleAddSubmenuSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const targetCat = newSubCatId || draftConfig.categories[0]?.id;
    if (!targetCat) {
      toast.error('Buat kategori terlebih dahulu.', 'Validasi Submenu');
      return;
    }
    const res = addSubmenuToDraft(newSubName, targetCat, newSubId, newSubIcon);
    if (res.success) {
      setNewSubName('');
      setNewSubId('');
      setShowAddSubmenuModal(false);
    } else {
      toast.error(res.error || 'Gagal menambah submenu.', 'Validasi Submenu');
    }
  };

  // Handle Delete Category execution
  const executeDeleteCategory = () => {
    if (!categoryToDelete) return;
    deleteCategoryFromDraft(categoryToDelete.id, submenusActionOnDelete);
    setCategoryToDelete(null);
  };

  // Icon selection helper
  const handleSelectIcon = (iconName: string) => {
    if (!iconPickerTarget) return;
    if (iconPickerTarget.type === 'category') {
      updateCategoryInDraft(iconPickerTarget.id, { icon: iconName });
    } else if (iconPickerTarget.type === 'standalone') {
      updateStandaloneMenuInDraft(iconPickerTarget.id, { icon: iconName });
    } else if (iconPickerTarget.type === 'submenu') {
      updateSubmenuInDraft(iconPickerTarget.id, { icon: iconName });
    }
    setIconPickerTarget(null);
  };

  const filteredIcons = AVAILABLE_ICON_NAMES.filter(name =>
    String(name || '').toLowerCase().includes(String(iconSearchQuery || '').toLowerCase())
  );

  return (
    <div className="space-y-6">
      {/* Top Banner: Soft Crystal Mist (Light) / Dark Purple Gloss (Night) */}
      <div className="bg-gradient-to-r from-[var(--theme-primary-soft)] via-[var(--theme-bg)] to-[var(--theme-secondary-soft)] dark:from-[#160D29] dark:via-[#2D124D] dark:to-[#160D29] border border-[var(--theme-primary-border)] dark:border-[#35105E] rounded-2xl p-5 shadow-lg dark:shadow-xl relative overflow-hidden">
        {/* Subtle decorative glow */}
        <div className="absolute -top-12 -right-12 w-48 h-48 bg-[var(--theme-primary)]/10 dark:bg-[#A855F7]/15 rounded-full blur-3xl pointer-events-none" />

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 relative z-10">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-[var(--theme-primary)] to-[var(--theme-primary-deep)] dark:from-[#7135B5] dark:to-[#A855F7] text-white flex items-center justify-center shrink-0 shadow-md dark:shadow-[0_0_20px_rgba(168,85,247,0.5)] border border-white/40 dark:border-[#E9D5FF]/30">
              <FolderTree className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2 className="text-base font-extrabold text-[var(--theme-text-primary)] dark:text-white tracking-wide">
                  Navigation Management
                </h2>
                {/* Supabase PostgreSQL Status Badge */}
                <div className="flex items-center gap-1.5 px-3 py-0.5 rounded-full text-[11px] font-semibold border bg-white/85 border-[var(--theme-border)] dark:bg-[#160D29]/80 dark:border-[#35105E]">
                  {isCloudSyncing ? (
                    <>
                      <RefreshCw className="w-3 h-3 text-[var(--theme-primary-deep)] dark:text-[#A855F7] animate-spin" />
                      <span className="text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]">Sinkronisasi Cloud...</span>
                    </>
                  ) : cloudSyncStatus === 'synced' ? (
                    <>
                      <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                      <span className="text-emerald-700 dark:text-emerald-300 font-bold">
                        Supabase PostgreSQL (app_settings/navigation)
                        {lastSyncTime ? ` · ${new Date(lastSyncTime).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}` : ''}
                      </span>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="w-3 h-3 text-rose-600 dark:text-rose-400" />
                      <span className="text-rose-700 dark:text-rose-300">Gagal Sinkronisasi</span>
                    </>
                  )}
                </div>

                {isDraftDirty && (
                  <span className="px-2.5 py-0.5 text-[10px] font-extrabold bg-amber-100 text-amber-800 border border-amber-300 dark:bg-amber-400/20 dark:text-amber-300 dark:border-amber-400/30 rounded-full animate-pulse">
                    Ada Perubahan Belum Disimpan
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#D8B4FE]/80 mt-1">
                Kelola {draftConfig.categories.length} Kategori Accordion, {draftConfig.standaloneMenus.length} Menu Mandiri, susunan submenu, mode accordion, serta drag &amp; drop reordering. Seluruh konfigurasi tersimpan permanen di Supabase PostgreSQL.
              </p>
            </div>
          </div>

          {/* Action Buttons: Simpan, Batalkan, Reset Default */}
          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              onClick={handleSave}
              disabled={isSaving}
              className="btn-3d-primary px-4 py-2 disabled:opacity-50 font-extrabold text-xs rounded-xl flex items-center gap-2 cursor-pointer"
              title="Simpan konfigurasi navigasi ke Supabase PostgreSQL"
            >
              {isSaving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>Simpan Perubahan</span>
            </button>

            {isDraftDirty && (
              <button
                onClick={cancelChanges}
                className="btn-3d-lilac px-3.5 py-2 font-bold text-xs rounded-xl flex items-center gap-1.5 cursor-pointer"
                title="Batalkan perubahan yang belum disimpan"
              >
                <X className="w-3.5 h-3.5" />
                <span>Batalkan</span>
              </button>
            )}

            <button
              onClick={handleReset}
              className="btn-3d-crimson px-3.5 py-2 font-bold text-xs rounded-xl flex items-center gap-1.5 cursor-pointer"
              title="Kembalikan susunan menu ke default bawaan sistem"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Default</span>
            </button>
          </div>
        </div>
      </div>

      {/* Nav Tabs for Section Switcher */}
      <div className="flex items-center gap-2 border-b border-[var(--theme-border)] dark:border-[#35105E] overflow-x-auto pb-1 text-xs font-bold">
        <button
          onClick={() => setActiveSection('standalone')}
          className={`px-4 py-2.5 rounded-t-xl flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
            activeSection === 'standalone'
              ? 'bg-[var(--theme-primary-soft)] text-[var(--theme-text-primary)] border-t-2 border-[var(--theme-primary)] dark:bg-[#35105E] dark:text-white dark:border-[#A855F7] shadow-inner'
              : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)] hover:bg-[var(--theme-bg-secondary)] dark:text-[#D8B4FE]/70 dark:hover:text-white dark:hover:bg-[#35105E]/40'
          }`}
        >
          <LayoutDashboard className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#A855F7]" />
          <span>Menu Mandiri ({draftConfig.standaloneMenus.length} Menu)</span>
          <span className="px-1.5 py-0.2 rounded-full bg-white border border-[var(--theme-primary-border)] text-[var(--theme-primary-deep)] dark:border-transparent dark:bg-[#160D29] text-[10px] dark:text-[#D8B4FE]">
            {draftConfig.standaloneMenus.length}
          </span>
        </button>

        <button
          onClick={() => setActiveSection('categories')}
          className={`px-4 py-2.5 rounded-t-xl flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
            activeSection === 'categories'
              ? 'bg-[var(--theme-primary-soft)] text-[var(--theme-text-primary)] border-t-2 border-[var(--theme-primary)] dark:bg-[#35105E] dark:text-white dark:border-[#A855F7] shadow-inner'
              : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)] hover:bg-[var(--theme-bg-secondary)] dark:text-[#D8B4FE]/70 dark:hover:text-white dark:hover:bg-[#35105E]/40'
          }`}
        >
          <Layers className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#A855F7]" />
          <span>Kategori Accordion ({draftConfig.categories.length} Kategori)</span>
          <span className="px-1.5 py-0.2 rounded-full bg-white border border-[var(--theme-primary-border)] text-[var(--theme-primary-deep)] dark:border-transparent dark:bg-[#160D29] text-[10px] dark:text-[#D8B4FE]">
            {draftConfig.categories.length}
          </span>
        </button>

        <button
          onClick={() => setActiveSection('submenus')}
          className={`px-4 py-2.5 rounded-t-xl flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
            activeSection === 'submenus'
              ? 'bg-[var(--theme-primary-soft)] text-[var(--theme-text-primary)] border-t-2 border-[var(--theme-primary)] dark:bg-[#35105E] dark:text-white dark:border-[#A855F7] shadow-inner'
              : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)] hover:bg-[var(--theme-bg-secondary)] dark:text-[#D8B4FE]/70 dark:hover:text-white dark:hover:bg-[#35105E]/40'
          }`}
        >
          <FolderTree className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#A855F7]" />
          <span>Pengaturan Submenu</span>
          <span className="px-1.5 py-0.2 rounded-full bg-white border border-[var(--theme-primary-border)] text-[var(--theme-primary-deep)] dark:border-transparent dark:bg-[#160D29] text-[10px] dark:text-[#D8B4FE]">
            {draftConfig.submenuItems.length}
          </span>
        </button>

        <button
          onClick={() => setActiveSection('settings')}
          className={`px-4 py-2.5 rounded-t-xl flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
            activeSection === 'settings'
              ? 'bg-[var(--theme-primary-soft)] text-[var(--theme-text-primary)] border-t-2 border-[var(--theme-primary)] dark:bg-[#35105E] dark:text-white dark:border-[#A855F7] shadow-inner'
              : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)] hover:bg-[var(--theme-bg-secondary)] dark:text-[#D8B4FE]/70 dark:hover:text-white dark:hover:bg-[#35105E]/40'
          }`}
        >
          <Sparkles className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#A855F7]" />
          <span>Pengaturan Accordion &amp; Animasi</span>
        </button>
      </div>

      {/* ======================================================== */}
      {/* SECTION 1: STANDALONE MENUS CONFIGURATION */}
      {/* ======================================================== */}
      {activeSection === 'standalone' && (
        <div className="bg-white/95 dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] rounded-2xl p-6 shadow-md dark:shadow-xl space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--theme-border)] dark:border-[#35105E]">
            <div>
              <h3 className="text-sm font-bold text-[var(--theme-text-primary)] dark:text-white flex items-center gap-2">
                <span>Pengaturan Menu Mandiri (Standalone Menu)</span>
              </h3>
              <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#D8B4FE]/70 mt-0.5">
                Menu utama yang berdiri sendiri, tampil sejajar di navigasi tanpa parent category dan tanpa accordion. Anda dapat mengubah nama, ikon, urutan, serta visibilitasnya.
              </p>
            </div>
            <div className="text-[11px] text-[var(--theme-primary-deep)] dark:text-[#D8B4FE]/80 font-mono bg-[var(--theme-primary-soft)] border border-[var(--theme-primary-border)] dark:border-transparent dark:bg-[#35105E]/60 px-3 py-1 rounded-lg">
              Total: {draftConfig.standaloneMenus.length} Menu Mandiri
            </div>
          </div>

          <div className="space-y-2">
            {[...draftConfig.standaloneMenus]
              .sort((a, b) => a.order - b.order)
              .map((menu, index) => {
                const isOver = dragOverIndex === index;

                return (
                  <div
                    key={menu.id}
                    draggable
                    onDragStart={(e) => handleStandaloneDragStart(e, menu.id, index)}
                    onDragOver={(e) => handleStandaloneDragOver(e, index)}
                    onDrop={(e) => handleStandaloneDrop(e, index)}
                    className={`flex items-center justify-between gap-3 p-3.5 rounded-xl border transition-all ${
                      isOver
                        ? 'border-[var(--theme-primary)] bg-[var(--theme-primary-soft)] dark:border-[#A855F7] dark:bg-[#7135B5]/30'
                        : menu.visible
                        ? 'border-[var(--theme-border)] bg-[var(--theme-bg)] hover:bg-[var(--theme-bg-secondary)] dark:border-[#35105E] dark:bg-[#24133F]/70 dark:hover:bg-[#35105E]/50'
                        : 'border-[var(--theme-border)] bg-[var(--theme-surface-soft)] dark:border-[#35105E]/40 dark:bg-[#160D29]/60 opacity-60'
                    }`}
                  >
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                      {/* Drag Handle */}
                      <div
                        className="cursor-grab active:cursor-grabbing p-1 text-[var(--theme-text-muted)] hover:text-[var(--theme-text-primary)] dark:text-[#D8B4FE]/60 dark:hover:text-white"
                        title="Tahan & geser untuk mengubah urutan (Drag & Drop)"
                      >
                        <GripVertical className="w-4 h-4" />
                      </div>

                      {/* Order Badge */}
                      <span className="w-6 text-[11px] font-mono text-[var(--theme-text-muted)] dark:text-[#D8B4FE]/60 text-center">
                        #{menu.order}
                      </span>

                      {/* Icon Button */}
                      <button
                        type="button"
                        onClick={() => setIconPickerTarget({ type: 'standalone', id: menu.id })}
                        className="w-8 h-8 rounded-lg bg-[var(--theme-primary-soft)] hover:bg-[var(--theme-secondary-soft)] text-[var(--theme-primary-deep)] hover:text-[#2E7D8B] border border-[var(--theme-primary-border)] dark:bg-[#35105E] dark:hover:bg-[#7135B5]/60 dark:text-[#D8B4FE] dark:hover:text-white flex items-center justify-center dark:border-[#7135B5]/40 transition-colors cursor-pointer shrink-0"
                        title="Klik untuk memilih ikon baru"
                      >
                        <NavigationIcon name={menu.icon} className="w-4 h-4" />
                      </button>

                      {/* Editable Name & ID */}
                      <div className="flex-1 min-w-0">
                        <input
                          type="text"
                          value={menu.name || (menu as any).label || ''}
                          onChange={(e) => updateStandaloneMenuInDraft(menu.id, { name: e.target.value })}
                          className="w-full max-w-sm px-2.5 py-1 text-xs font-bold text-[var(--theme-text-primary)] bg-white border border-[var(--theme-border)] focus:border-[var(--theme-primary)] focus:ring-1 focus:ring-[var(--theme-primary)] dark:text-white dark:bg-[#160D29] dark:border-[#35105E] rounded-lg dark:focus:border-[#A855F7] dark:focus:ring-[#A855F7]"
                        />
                        <div className="text-[10px] text-[var(--theme-text-secondary)] dark:text-[#D8B4FE]/60 font-mono mt-0.5">
                          ID: <span className="text-[var(--theme-primary-deep)] dark:text-[#A855F7]">{menu.id}</span>
                          {menu.roles && ` · Roles: ${menu.roles.join(', ')}`}
                        </div>
                      </div>
                    </div>

                    {/* Controls: Up, Down, Visibility, Delete */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => moveStandaloneMenuInDraft(menu.id, 'up')}
                        disabled={index === 0}
                        className="p-1.5 rounded-lg border border-[var(--theme-border)] text-[var(--theme-text-secondary)] bg-white hover:bg-[var(--theme-bg-secondary)] dark:bg-transparent dark:border-[#35105E] dark:text-[#D8B4FE] dark:hover:bg-[#35105E] disabled:opacity-20 cursor-pointer"
                        title="Geser Naik"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => moveStandaloneMenuInDraft(menu.id, 'down')}
                        disabled={index === draftConfig.standaloneMenus.length - 1}
                        className="p-1.5 rounded-lg border border-[var(--theme-border)] text-[var(--theme-text-secondary)] bg-white hover:bg-[var(--theme-bg-secondary)] dark:bg-transparent dark:border-[#35105E] dark:text-[#D8B4FE] dark:hover:bg-[#35105E] disabled:opacity-20 cursor-pointer"
                        title="Geser Turun"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>

                      <button
                        onClick={() => updateStandaloneMenuInDraft(menu.id, { visible: !menu.visible })}
                        className={`p-1.5 rounded-lg border cursor-pointer ${
                          menu.visible
                            ? 'border-emerald-300 text-emerald-700 bg-emerald-50 dark:border-emerald-500/40 dark:text-emerald-400 dark:bg-emerald-950/30'
                            : 'border-[var(--theme-border)] text-[var(--theme-text-muted)] bg-[var(--theme-bg)] dark:border-slate-700 dark:text-slate-500 dark:bg-slate-900/40'
                        }`}
                        title={menu.visible ? 'Sembunyikan menu dari navigasi' : 'Tampilkan menu di navigasi'}
                      >
                        {menu.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      </button>

                      <button
                        onClick={() =>
                          setConfirmDialog({
                            type: 'delete_standalone',
                            id: menu.id,
                            name: menu.name || (menu as any).label || menu.id
                          })
                        }
                        className="p-1.5 rounded-lg border border-rose-200 text-rose-600 bg-rose-50 hover:bg-rose-100 dark:bg-transparent dark:border-rose-500/30 dark:text-rose-400 dark:hover:bg-rose-950/40 cursor-pointer"
                        title="Hapus dari konfigurasi"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* SECTION 2: ACCORDION CATEGORIES CONFIGURATION */}
      {/* ======================================================== */}
      {activeSection === 'categories' && (
        <div className="bg-white/95 dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] rounded-2xl p-6 shadow-md dark:shadow-xl space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--theme-border)] dark:border-[#35105E]">
            <div>
              <h3 className="text-sm font-bold text-[var(--theme-text-primary)] dark:text-white flex items-center gap-2">
                <span>Pengaturan Kategori Accordion ({draftConfig.categories.length} Kategori)</span>
              </h3>
              <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#D8B4FE]/70 mt-0.5">
                Kategori utama meliputi Work Order Operations, Contractor &amp; Field Operations, Reports &amp; Analytics, Database &amp; Data Integrity, dan System Administration.
              </p>
            </div>
            <button
              onClick={() => setShowAddCategoryModal(true)}
              className="btn-3d-primary px-3.5 py-1.5 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 cursor-pointer shadow-md transition-all self-start sm:self-auto"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Kategori</span>
            </button>
          </div>

          <div className="space-y-3">
            {[...draftConfig.categories]
              .sort((a, b) => a.order - b.order)
              .map((cat, index) => {
                const submenusCount = draftConfig.submenuItems.filter(s => s.categoryId === cat.id).length;
                const isOver = dragOverIndex === index;

                return (
                  <div
                    key={cat.id}
                    draggable
                    onDragStart={(e) => handleCategoryDragStart(e, cat.id, index)}
                    onDragOver={(e) => handleCategoryDragOver(e, index)}
                    onDrop={(e) => handleCategoryDrop(e, index)}
                    className={`p-4 rounded-xl border transition-all ${
                      isOver
                        ? 'border-[var(--theme-primary)] bg-[var(--theme-primary-soft)] dark:border-[#A855F7] dark:bg-[#7135B5]/30'
                        : cat.visible
                        ? 'border-[var(--theme-border)] bg-[var(--theme-bg)] dark:border-[#35105E] dark:bg-[#24133F]/70'
                        : 'border-[var(--theme-border)] bg-[var(--theme-surface-soft)] dark:border-[#35105E]/40 dark:bg-[#160D29]/60 opacity-60'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-3 flex-1 min-w-0">
                        {/* Drag Handle */}
                        <div
                          className="cursor-grab active:cursor-grabbing p-1 text-[var(--theme-text-muted)] hover:text-[var(--theme-text-primary)] dark:text-[#D8B4FE]/60 dark:hover:text-white"
                          title="Tahan & geser untuk mengubah urutan kategori"
                        >
                          <GripVertical className="w-4 h-4" />
                        </div>

                        {/* Order Badge */}
                        <span className="w-6 text-[11px] font-mono text-[var(--theme-text-muted)] dark:text-[#D8B4FE]/60 text-center">
                          #{cat.order}
                        </span>

                        {/* Category Icon */}
                        <button
                          type="button"
                          onClick={() => setIconPickerTarget({ type: 'category', id: cat.id })}
                          className="w-9 h-9 rounded-lg bg-[var(--theme-primary-soft)] hover:bg-[var(--theme-secondary-soft)] text-[var(--theme-primary-deep)] hover:text-[#2E7D8B] border border-[var(--theme-primary-border)] dark:bg-[#35105E] dark:hover:bg-[#7135B5]/60 dark:text-[#D8B4FE] dark:hover:text-white flex items-center justify-center dark:border-[#7135B5]/40 transition-colors cursor-pointer shrink-0"
                          title="Ganti Ikon Kategori"
                        >
                          <NavigationIcon name={cat.icon} className="w-4 h-4" />
                        </button>

                        {/* Name input */}
                        <div className="flex-1 min-w-0">
                          <input
                            type="text"
                            value={cat.name || cat.title || (cat as any).label || ''}
                            onChange={(e) => updateCategoryInDraft(cat.id, { name: e.target.value })}
                            className="w-full max-w-sm px-2.5 py-1 text-xs font-bold text-[var(--theme-text-primary)] bg-white border border-[var(--theme-border)] focus:border-[var(--theme-primary)] dark:text-white dark:bg-[#160D29] dark:border-[#35105E] rounded-lg dark:focus:border-[#A855F7]"
                          />
                          <div className="text-[10px] text-[var(--theme-text-secondary)] dark:text-[#D8B4FE]/60 font-mono mt-0.5">
                            ID: <span className="text-[var(--theme-primary-deep)] dark:text-[#A855F7]">{cat.id}</span> · Memiliki {submenusCount} submenu
                          </div>
                        </div>
                      </div>

                      {/* Category Options: Mode (Accordion/Static), Up/Down, Visibility, Delete */}
                      <div className="flex items-center gap-2 flex-wrap">
                        {/* Mode Select */}
                        <select
                          value={cat.mode}
                          onChange={(e) => updateCategoryInDraft(cat.id, { mode: e.target.value as any })}
                          className="px-2.5 py-1 text-xs bg-white text-[var(--theme-text-primary)] border border-[var(--theme-border)] dark:bg-[#160D29] dark:text-[#D8B4FE] dark:border-[#35105E] rounded-lg cursor-pointer font-semibold"
                        >
                          <option value="accordion">Accordion (Collapse)</option>
                          <option value="static">Static (Selalu Buka)</option>
                        </select>

                        {/* Up/Down buttons */}
                        <button
                          onClick={() => moveCategoryInDraft(cat.id, 'up')}
                          disabled={index === 0}
                          className="p-1.5 rounded-lg border border-[var(--theme-border)] text-[var(--theme-text-secondary)] bg-white hover:bg-[var(--theme-bg-secondary)] dark:bg-transparent dark:border-[#35105E] dark:text-[#D8B4FE] dark:hover:bg-[#35105E] disabled:opacity-20 cursor-pointer"
                          title="Geser Naik"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => moveCategoryInDraft(cat.id, 'down')}
                          disabled={index === draftConfig.categories.length - 1}
                          className="p-1.5 rounded-lg border border-[var(--theme-border)] text-[var(--theme-text-secondary)] bg-white hover:bg-[var(--theme-bg-secondary)] dark:bg-transparent dark:border-[#35105E] dark:text-[#D8B4FE] dark:hover:bg-[#35105E] disabled:opacity-20 cursor-pointer"
                          title="Geser Turun"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>

                        {/* Visibility Toggle */}
                        <button
                          onClick={() => updateCategoryInDraft(cat.id, { visible: !cat.visible })}
                          className={`p-1.5 rounded-lg border cursor-pointer ${
                            cat.visible
                              ? 'border-emerald-300 text-emerald-700 bg-emerald-50 dark:border-emerald-500/40 dark:text-emerald-400 dark:bg-emerald-950/30'
                              : 'border-[var(--theme-border)] text-[var(--theme-text-muted)] bg-[var(--theme-bg)] dark:border-slate-700 dark:text-slate-500 dark:bg-slate-900/40'
                          }`}
                          title={cat.visible ? 'Sembunyikan kategori' : 'Tampilkan kategori'}
                        >
                          {cat.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        </button>

                        {/* Delete Category */}
                        <button
                          onClick={() => setCategoryToDelete(cat)}
                          className="p-1.5 rounded-lg border border-rose-200 text-rose-600 bg-rose-50 hover:bg-rose-100 dark:bg-transparent dark:border-rose-500/30 dark:text-rose-400 dark:hover:bg-rose-950/40 cursor-pointer"
                          title="Hapus Kategori"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* SECTION 3: SUBMENUS CONFIGURATION */}
      {/* ======================================================== */}
      {activeSection === 'submenus' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white/95 dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] rounded-2xl p-5 shadow-md dark:shadow-xl">
            <div>
              <h3 className="text-sm font-bold text-[var(--theme-text-primary)] dark:text-white flex items-center gap-2">
                <span>Pengaturan Submenu Per Kategori</span>
              </h3>
              <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#D8B4FE]/70 mt-0.5">
                Atur urutan submenu dalam kategori, pindahkan submenu ke kategori lain (dropdown / drag &amp; drop), ubah nama &amp; ikon submenu.
              </p>
            </div>
            <button
              onClick={() => setShowAddSubmenuModal(true)}
              className="btn-3d-primary px-3.5 py-1.5 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 cursor-pointer shadow-md transition-all self-start sm:self-auto"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Submenu</span>
            </button>
          </div>

          {/* Grouped by Parent Category */}
          {draftConfig.categories.map((category) => {
            const submenus = draftConfig.submenuItems
              .filter(s => {
                const sCat = String(s.categoryId || (s as any).parentCategoryId || '').toLowerCase();
                const cId = String(category.id || '').toLowerCase();
                return sCat === cId ||
                  (cId.includes('contractor') && sCat.includes('contractor')) ||
                  (cId.includes('installer') && sCat.includes('installer')) ||
                  ((cId.includes('tambahan') || cId.includes('extra')) &&
                   (sCat.includes('tambahan') || sCat.includes('extra')));
              })
              .sort((a, b) => a.order - b.order);

            return (
              <div
                key={category.id}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverCategory(category.id);
                }}
                className={`bg-white/95 dark:bg-[#160D29] border rounded-2xl overflow-hidden shadow-md dark:shadow-xl transition-all ${
                  dragOverCategory === category.id && draggedItem?.type === 'submenu' && draggedItem.categoryId !== category.id
                    ? 'border-[var(--theme-primary)] ring-2 ring-[var(--theme-primary)]/25 dark:border-[#A855F7] dark:ring-[#A855F7]/30'
                    : 'border-[var(--theme-border)] dark:border-[#35105E]'
                }`}
              >
                {/* Category Group Header */}
                <div className="bg-gradient-to-r from-[var(--theme-primary-soft)] via-[var(--theme-bg)] to-[var(--theme-secondary-soft)] dark:from-[#24133F] dark:to-[#160D29] px-5 py-3 border-b border-[var(--theme-border)] dark:border-[#35105E] flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <NavigationIcon name={category.icon} className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#A855F7]" />
                    <span className="font-extrabold text-[var(--theme-text-primary)] dark:text-white text-xs uppercase tracking-wider">
                      {category.name}
                    </span>
                    <span className="text-[10px] bg-white border border-[var(--theme-primary-border)] text-[var(--theme-primary-deep)] dark:border-transparent dark:bg-[#35105E] dark:text-[#D8B4FE] px-2 py-0.5 rounded-full font-bold">
                      {submenus.length} submenu
                    </span>
                  </div>
                  <span className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#D8B4FE]/60 font-mono">
                    Mode: {category.mode === 'accordion' ? 'Accordion' : 'Static'}
                  </span>
                </div>

                {/* Submenus List */}
                <div className="divide-y divide-[var(--theme-border)] dark:divide-[#35105E]/50">
                  {submenus.length === 0 ? (
                    <div className="p-6 text-center text-xs text-[var(--theme-text-muted)] dark:text-[#D8B4FE]/50 italic">
                      Belum ada submenu di kategori ini. Anda dapat menggeser (drag &amp; drop) submenu dari kategori lain ke sini.
                    </div>
                  ) : (
                    submenus.map((sub, subIndex) => {
                      const isOver = dragOverIndex === subIndex && dragOverCategory === category.id;

                      return (
                        <div
                          key={sub.id}
                          draggable
                          onDragStart={(e) => handleSubmenuDragStart(e, sub.id, subIndex, category.id)}
                          onDragOver={(e) => handleSubmenuDragOver(e, subIndex, category.id)}
                          onDrop={(e) => handleSubmenuDrop(e, subIndex, category.id)}
                          className={`p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-all ${
                            isOver
                              ? 'bg-[var(--theme-primary-soft)] border-t border-[var(--theme-primary)] dark:bg-[#7135B5]/25 dark:border-[#A855F7]'
                              : sub.visible
                              ? 'odd:bg-white even:bg-[var(--theme-surface-soft)] hover:bg-[var(--theme-bg-secondary)] dark:odd:bg-transparent dark:even:bg-transparent dark:hover:bg-[#35105E]/30'
                              : 'opacity-50 bg-[var(--theme-bg)] dark:bg-[#160D29]/40'
                          }`}
                        >
                          <div className="flex items-center gap-3 flex-1 min-w-0">
                            {/* Drag Handle */}
                            <div
                              className="cursor-grab active:cursor-grabbing p-1 text-[var(--theme-text-muted)] hover:text-[var(--theme-text-primary)] dark:text-[#D8B4FE]/60 dark:hover:text-white"
                              title="Tahan & geser untuk memindahkan atau mengubah urutan"
                            >
                              <GripVertical className="w-4 h-4" />
                            </div>

                            {/* Order */}
                            <span className="w-6 text-[11px] font-mono text-[var(--theme-text-muted)] dark:text-[#D8B4FE]/60 text-center">
                              #{sub.order}
                            </span>

                            {/* Submenu Icon */}
                            <button
                              type="button"
                              onClick={() => setIconPickerTarget({ type: 'submenu', id: sub.id })}
                              className="w-8 h-8 rounded-lg bg-[var(--theme-primary-soft)] hover:bg-[var(--theme-secondary-soft)] text-[var(--theme-primary-deep)] hover:text-[#2E7D8B] border border-[var(--theme-primary-border)] dark:bg-[#35105E] dark:hover:bg-[#7135B5]/60 dark:text-[#D8B4FE] dark:hover:text-white flex items-center justify-center dark:border-[#7135B5]/40 transition-colors cursor-pointer shrink-0"
                              title="Ganti Ikon Submenu"
                            >
                              <NavigationIcon name={sub.icon} className="w-3.5 h-3.5" />
                            </button>

                            {/* Editable Name & ID */}
                            <div className="flex-1 min-w-0">
                              <input
                                type="text"
                                value={sub.name || (sub as any).label || ''}
                                onChange={(e) => updateSubmenuInDraft(sub.id, { name: e.target.value })}
                                className="w-full max-w-sm px-2.5 py-1 text-xs font-semibold text-[var(--theme-text-primary)] bg-white border border-[var(--theme-border)] focus:border-[var(--theme-primary)] dark:text-white dark:bg-[#160D29] dark:border-[#35105E] rounded-lg dark:focus:border-[#A855F7]"
                              />
                              <div className="text-[10px] text-[var(--theme-text-secondary)] dark:text-[#D8B4FE]/60 font-mono mt-0.5">
                                ID: <span className="text-[var(--theme-primary-deep)] dark:text-[#A855F7]">{sub.id}</span>
                                {sub.roles && ` · Roles: ${sub.roles.join(', ')}`}
                              </div>
                            </div>
                          </div>

                          {/* Controls: Move Category, Up, Down, Visibility, Delete */}
                          <div className="flex items-center gap-2 flex-wrap self-end sm:self-auto">
                            {/* Target Category Selector */}
                            <div className="flex items-center gap-1.5">
                              <span className="text-[10px] text-[var(--theme-text-secondary)] dark:text-[#D8B4FE]/60">Kategori:</span>
                              <select
                                value={sub.categoryId}
                                onChange={(e) => moveSubmenuToCategoryInDraft(sub.id, e.target.value)}
                                className="text-xs px-2 py-1 bg-white border border-[var(--theme-border)] text-[var(--theme-text-primary)] dark:bg-[#160D29] dark:border-[#35105E] rounded-lg dark:text-[#D8B4FE] font-medium cursor-pointer"
                              >
                                {draftConfig.categories.map(c => (
                                  <option key={c.id} value={c.id}>{c.name}</option>
                                ))}
                              </select>
                            </div>

                            {/* Up / Down */}
                            <button
                              onClick={() => moveSubmenuInDraft(sub.id, 'up')}
                              disabled={subIndex === 0}
                              className="p-1.5 rounded-lg border border-[var(--theme-border)] text-[var(--theme-text-secondary)] bg-white hover:bg-[var(--theme-bg-secondary)] dark:bg-transparent dark:border-[#35105E] dark:text-[#D8B4FE] dark:hover:bg-[#35105E] disabled:opacity-20 cursor-pointer"
                              title="Geser Naik"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => moveSubmenuInDraft(sub.id, 'down')}
                              disabled={subIndex === submenus.length - 1}
                              className="p-1.5 rounded-lg border border-[var(--theme-border)] text-[var(--theme-text-secondary)] bg-white hover:bg-[var(--theme-bg-secondary)] dark:bg-transparent dark:border-[#35105E] dark:text-[#D8B4FE] dark:hover:bg-[#35105E] disabled:opacity-20 cursor-pointer"
                              title="Geser Turun"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>

                            {/* Visibility */}
                            <button
                              onClick={() => updateSubmenuInDraft(sub.id, { visible: !sub.visible })}
                              className={`p-1.5 rounded-lg border cursor-pointer ${
                                sub.visible
                                  ? 'border-emerald-300 text-emerald-700 bg-emerald-50 dark:border-emerald-500/40 dark:text-emerald-400 dark:bg-emerald-950/30'
                                  : 'border-[var(--theme-border)] text-[var(--theme-text-muted)] bg-[var(--theme-bg)] dark:border-slate-700 dark:text-slate-500 dark:bg-slate-900/40'
                              }`}
                              title={sub.visible ? 'Sembunyikan submenu' : 'Tampilkan submenu'}
                            >
                              {sub.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                            </button>

                            {/* Delete */}
                            <button
                              onClick={() =>
                                setConfirmDialog({
                                  type: 'delete_submenu',
                                  id: sub.id,
                                  name: sub.name || (sub as any).label || sub.id
                                })
                              }
                              className="p-1.5 rounded-lg border border-rose-200 text-rose-600 bg-rose-50 hover:bg-rose-100 dark:bg-transparent dark:border-rose-500/30 dark:text-rose-400 dark:hover:bg-rose-950/40 cursor-pointer"
                              title="Hapus Submenu"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ======================================================== */}
      {/* SECTION 4: ACCORDION & ANIMATION SETTINGS */}
      {/* ======================================================== */}
      {activeSection === 'settings' && (
        <div className="bg-white/95 dark:bg-[#160D29] border border-[var(--theme-border)] dark:border-[#35105E] rounded-2xl p-6 shadow-md dark:shadow-xl space-y-6">
          <div className="pb-3 border-b border-[var(--theme-border)] dark:border-[#35105E]">
            <h3 className="text-sm font-bold text-[var(--theme-text-primary)] dark:text-white flex items-center gap-2">
              <span>Pengaturan Perilaku Accordion &amp; Animasi</span>
            </h3>
            <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#D8B4FE]/70 mt-0.5">
              Atur apakah beberapa kategori accordion dapat dibuka bersamaan secara independen, serta animasi transisi expand/collapse.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Setting 1: Allow Multiple Open */}
            <div className="p-4 rounded-xl border border-[var(--theme-border)] bg-[var(--theme-bg)] dark:border-[#35105E] dark:bg-[#24133F]/50 space-y-2">
              <div className="flex items-center justify-between">
                <label className="font-bold text-xs text-[var(--theme-text-primary)] dark:text-white">
                  Multi-Submenu Collapse (Buka Bersamaan)
                </label>
                <input
                  type="checkbox"
                  checked={draftConfig.accordionSettings?.allowMultipleOpen ?? true}
                  onChange={(e) => updateAccordionSettingsInDraft({ allowMultipleOpen: e.target.checked })}
                  className="rounded text-[var(--theme-primary)] dark:text-[#A855F7] w-4 h-4 cursor-pointer focus:ring-[var(--theme-primary)] dark:focus:ring-[#A855F7]"
                />
              </div>
              <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#D8B4FE]/70 leading-relaxed">
                Ketika aktif, pengguna dapat membuka beberapa kategori secara independen tanpa otomatis menutup kategori lain yang sedang terbuka.
              </p>
            </div>

            {/* Setting 2: Smooth Animation */}
            <div className="p-4 rounded-xl border border-[var(--theme-border)] bg-[var(--theme-bg)] dark:border-[#35105E] dark:bg-[#24133F]/50 space-y-2">
              <div className="flex items-center justify-between">
                <label className="font-bold text-xs text-[var(--theme-text-primary)] dark:text-white">
                  Animasi Halus Expand / Collapse
                </label>
                <input
                  type="checkbox"
                  checked={draftConfig.accordionSettings?.smoothAnimation ?? true}
                  onChange={(e) => updateAccordionSettingsInDraft({ smoothAnimation: e.target.checked })}
                  className="rounded text-[var(--theme-primary)] dark:text-[#A855F7] w-4 h-4 cursor-pointer focus:ring-[var(--theme-primary)] dark:focus:ring-[#A855F7]"
                />
              </div>
              <p className="text-[11px] text-[var(--theme-text-secondary)] dark:text-[#D8B4FE]/70 leading-relaxed">
                Mengaktifkan transisi CSS halus untuk chevron dan rotasi panah indikator saat kategori dibuka atau ditutup.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL 1: ADD CATEGORY */}
      {/* ======================================================== */}
      <ResponsiveModal
        isOpen={showAddCategoryModal}
        onClose={() => setShowAddCategoryModal(false)}
        title="Tambah Kategori Navigasi Baru"
        icon={<FolderPlus className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#A855F7]" />}
        variant="dark_purple"
        size="sm"
        mobileVariant="sheet"
        zIndexClass="z-60"
      >
        <form onSubmit={handleAddCategorySubmit} className="space-y-4 text-xs text-[var(--theme-text-primary)] dark:text-white">
          <div>
            <label className="block text-[var(--theme-text-secondary)] dark:text-[#D8B4FE] font-bold mb-1">Nama Kategori</label>
            <input
              type="text"
              placeholder="misal: Operasional Khusus"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              className="w-full px-3 py-2 bg-[var(--theme-bg)] border border-[var(--theme-border)] text-[var(--theme-text-primary)] focus:border-[var(--theme-primary)] dark:bg-[#24133F] dark:border-[#35105E] rounded-xl dark:text-white dark:focus:border-[#A855F7]"
              required
            />
          </div>

          <div>
            <label className="block text-[var(--theme-text-secondary)] dark:text-[#D8B4FE] font-bold mb-1">Ikon Kategori</label>
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 rounded-lg bg-[var(--theme-primary-soft)] border border-[var(--theme-primary-border)] text-[var(--theme-primary-deep)] dark:bg-[#24133F] dark:border-[#35105E] flex items-center justify-center dark:text-[#A855F7] shrink-0">
                <NavigationIcon name={newCatIcon} className="w-4 h-4" />
              </div>
              <select
                value={newCatIcon}
                onChange={(e) => setNewCatIcon(e.target.value)}
                className="flex-1 min-w-0 px-3 py-2 bg-[var(--theme-bg)] border border-[var(--theme-border)] text-[var(--theme-text-primary)] dark:bg-[#24133F] dark:border-[#35105E] rounded-xl dark:text-white font-medium"
              >
                {AVAILABLE_ICON_NAMES.map(name => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[var(--theme-text-secondary)] dark:text-[#D8B4FE] font-bold mb-1">Mode Kategori</label>
            <select
              value={newCatMode}
              onChange={(e) => setNewCatMode(e.target.value as any)}
              className="w-full px-3 py-2 bg-[var(--theme-bg)] border border-[var(--theme-border)] text-[var(--theme-text-primary)] dark:bg-[#24133F] dark:border-[#35105E] rounded-xl dark:text-white font-medium"
            >
              <option value="accordion">Accordion (Dapat di-collapse)</option>
              <option value="static">Static (Selalu terbuka)</option>
            </select>
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-[var(--theme-border)] dark:border-[#35105E]">
            <button
              type="button"
              onClick={() => setShowAddCategoryModal(false)}
              className="px-4 py-2 bg-[var(--theme-bg-secondary)] hover:bg-[var(--theme-border)] text-[var(--theme-text-secondary)] dark:bg-[#24133F] dark:hover:bg-[#35105E] dark:text-[#D8B4FE] font-bold rounded-xl cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="btn-3d-primary px-4 py-2 text-white font-extrabold rounded-xl shadow-md cursor-pointer"
            >
              Tambah Kategori
            </button>
          </div>
        </form>
      </ResponsiveModal>

      {/* ======================================================== */}
      {/* MODAL 2: ADD SUBMENU */}
      {/* ======================================================== */}
      <ResponsiveModal
        isOpen={showAddSubmenuModal}
        onClose={() => setShowAddSubmenuModal(false)}
        title="Tambah Submenu Baru"
        icon={<Plus className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#A855F7]" />}
        variant="dark_purple"
        size="sm"
        mobileVariant="sheet"
        zIndexClass="z-60"
      >
        <form onSubmit={handleAddSubmenuSubmit} className="space-y-4 text-xs text-[var(--theme-text-primary)] dark:text-white">
          <div>
            <label className="block text-[var(--theme-text-secondary)] dark:text-[#D8B4FE] font-bold mb-1">Nama Submenu</label>
            <input
              type="text"
              placeholder="misal: Laporan Tambahan"
              value={newSubName}
              onChange={(e) => {
                setNewSubName(e.target.value);
                if (!newSubId) {
                  setNewSubId(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_'));
                }
              }}
              className="w-full px-3 py-2 bg-[var(--theme-bg)] border border-[var(--theme-border)] text-[var(--theme-text-primary)] focus:border-[var(--theme-primary)] dark:bg-[#24133F] dark:border-[#35105E] rounded-xl dark:text-white dark:focus:border-[#A855F7]"
              required
            />
          </div>

          <div>
            <label className="block text-[var(--theme-text-secondary)] dark:text-[#D8B4FE] font-bold mb-1">ID Submenu (Route/Key)</label>
            <input
              type="text"
              placeholder="misal: extra_reports"
              value={newSubId}
              onChange={(e) => setNewSubId(e.target.value)}
              className="w-full px-3 py-2 bg-[var(--theme-bg)] border border-[var(--theme-border)] text-[var(--theme-text-primary)] focus:border-[var(--theme-primary)] dark:bg-[#24133F] dark:border-[#35105E] rounded-xl dark:text-white font-mono dark:focus:border-[#A855F7]"
              required
            />
            <p className="text-[10px] text-[var(--theme-text-muted)] dark:text-[#D8B4FE]/60 mt-0.5">
              Gunakan ID yang unik, tidak boleh bertabrakan dengan ID menu lain.
            </p>
          </div>

          <div>
            <label className="block text-[var(--theme-text-secondary)] dark:text-[#D8B4FE] font-bold mb-1">Parent Category</label>
            <select
              value={newSubCatId || draftConfig.categories[0]?.id}
              onChange={(e) => setNewSubCatId(e.target.value)}
              className="w-full px-3 py-2 bg-[var(--theme-bg)] border border-[var(--theme-border)] text-[var(--theme-text-primary)] dark:bg-[#24133F] dark:border-[#35105E] rounded-xl dark:text-white font-medium"
            >
              {draftConfig.categories.map(c => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[var(--theme-text-secondary)] dark:text-[#D8B4FE] font-bold mb-1">Ikon</label>
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 rounded-lg bg-[var(--theme-primary-soft)] border border-[var(--theme-primary-border)] text-[var(--theme-primary-deep)] dark:bg-[#24133F] dark:border-[#35105E] flex items-center justify-center dark:text-[#A855F7] shrink-0">
                <NavigationIcon name={newSubIcon} className="w-4 h-4" />
              </div>
              <select
                value={newSubIcon}
                onChange={(e) => setNewSubIcon(e.target.value)}
                className="flex-1 min-w-0 px-3 py-2 bg-[var(--theme-bg)] border border-[var(--theme-border)] text-[var(--theme-text-primary)] dark:bg-[#24133F] dark:border-[#35105E] rounded-xl dark:text-white font-medium"
              >
                {AVAILABLE_ICON_NAMES.map(name => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-[var(--theme-border)] dark:border-[#35105E]">
            <button
              type="button"
              onClick={() => setShowAddSubmenuModal(false)}
              className="px-4 py-2 bg-[var(--theme-bg-secondary)] hover:bg-[var(--theme-border)] text-[var(--theme-text-secondary)] dark:bg-[#24133F] dark:hover:bg-[#35105E] dark:text-[#D8B4FE] font-bold rounded-xl cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="btn-3d-primary px-4 py-2 text-white font-extrabold rounded-xl shadow-md cursor-pointer"
            >
              Simpan Submenu
            </button>
          </div>
        </form>
      </ResponsiveModal>

      {/* ======================================================== */}
      {/* MODAL 3: DELETE CATEGORY CONFIRMATION */}
      {/* ======================================================== */}
      <ResponsiveModal
        isOpen={Boolean(categoryToDelete)}
        onClose={() => setCategoryToDelete(null)}
        title={categoryToDelete ? `Konfirmasi Hapus Kategori "${categoryToDelete.name}"` : 'Hapus Kategori'}
        icon={<AlertCircle className="w-4 h-4 text-rose-500 dark:text-rose-400" />}
        variant="dark_purple"
        size="sm"
        mobileVariant="sheet"
        zIndexClass="z-60"
        footer={
          <>
            <button
              type="button"
              onClick={() => setCategoryToDelete(null)}
              className="px-4 py-2 bg-[var(--theme-bg-secondary)] hover:bg-[var(--theme-border)] text-[var(--theme-text-secondary)] dark:bg-[#24133F] dark:hover:bg-[#35105E] dark:text-[#D8B4FE] font-bold rounded-xl cursor-pointer text-xs"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={executeDeleteCategory}
              className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-extrabold rounded-xl shadow-md cursor-pointer text-xs"
            >
              Hapus Kategori
            </button>
          </>
        }
      >
        <div className="space-y-4 text-xs text-[var(--theme-text-primary)] dark:text-white">
          <p className="text-[var(--theme-text-secondary)] dark:text-[#D8B4FE]/80 leading-relaxed">
            Kategori ini mungkin memiliki beberapa submenu. Apa yang ingin Anda lakukan terhadap submenu di dalam kategori ini?
          </p>

          <div className="space-y-2">
            <label className="flex items-center gap-2.5 p-2.5 bg-[var(--theme-bg)] border-[var(--theme-border)] dark:bg-[#24133F] rounded-xl border dark:border-[#35105E] cursor-pointer">
              <input
                type="radio"
                name="del_action"
                checked={submenusActionOnDelete === 'move_to_tambahan'}
                onChange={() => setSubmenusActionOnDelete('move_to_tambahan')}
                className="text-[var(--theme-primary)] dark:text-[#A855F7]"
              />
              <span className="font-semibold text-[var(--theme-text-primary)] dark:text-white">Pindahkan submenu ke "Menu Tambahan"</span>
            </label>

            <label className="flex items-center gap-2.5 p-2.5 bg-[var(--theme-bg)] border-[var(--theme-border)] dark:bg-[#24133F] rounded-xl border dark:border-[#35105E] cursor-pointer">
              <input
                type="radio"
                name="del_action"
                checked={submenusActionOnDelete === 'disable'}
                onChange={() => setSubmenusActionOnDelete('disable')}
                className="text-[var(--theme-primary)] dark:text-[#A855F7]"
              />
              <span className="font-semibold text-[var(--theme-text-primary)] dark:text-white">Nonaktifkan (sembunyikan) semua submenu</span>
            </label>
          </div>
        </div>
      </ResponsiveModal>

      {/* ======================================================== */}
      {/* MODAL 4: ICON PICKER MODAL */}
      {/* ======================================================== */}
      <ResponsiveModal
        isOpen={Boolean(iconPickerTarget)}
        onClose={() => setIconPickerTarget(null)}
        title="Pilih Ikon Lucide"
        icon={<Sparkles className="w-4 h-4 text-[var(--theme-primary-deep)] dark:text-[#A855F7]" />}
        variant="dark_purple"
        size="md"
        mobileVariant="sheet"
        zIndexClass="z-60"
        footer={
          <button
            type="button"
            onClick={() => setIconPickerTarget(null)}
            className="px-4 py-2 bg-[var(--theme-bg-secondary)] hover:bg-[var(--theme-border)] text-[var(--theme-text-secondary)] dark:bg-[#24133F] dark:hover:bg-[#35105E] dark:text-[#D8B4FE] font-bold rounded-xl cursor-pointer text-xs"
          >
            Tutup
          </button>
        }
      >
        <div className="space-y-4 text-xs text-[var(--theme-text-primary)] dark:text-white">
          {/* Search Input */}
          <div className="relative">
            <Search className="w-4 h-4 text-[var(--theme-text-muted)] dark:text-[#D8B4FE]/60 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Cari nama ikon..."
              value={iconSearchQuery}
              onChange={(e) => setIconSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 bg-[var(--theme-bg)] border border-[var(--theme-border)] text-[var(--theme-text-primary)] focus:border-[var(--theme-primary)] dark:bg-[#24133F] dark:border-[#35105E] rounded-xl dark:text-white dark:focus:border-[#A855F7]"
              autoFocus
            />
          </div>

          {/* Icons Grid */}
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5 p-0.5 max-h-[45vh] overflow-y-auto scrollbar-thin scrollbar-thumb-[var(--theme-primary-border)] dark:scrollbar-thumb-[#35105E]">
            {filteredIcons.map(iconName => (
              <button
                key={iconName}
                type="button"
                onClick={() => handleSelectIcon(iconName)}
                className="flex flex-col items-center justify-center gap-1.5 p-3 rounded-xl bg-[var(--theme-bg)] hover:bg-[var(--theme-primary-soft)] border border-[var(--theme-border)] hover:border-[var(--theme-primary-border)] dark:bg-[#24133F]/70 dark:hover:bg-[#7135B5]/50 dark:border-[#35105E] dark:hover:border-[#A855F7] transition-all cursor-pointer group"
              >
                <NavigationIcon name={iconName} className="w-5 h-5 text-[var(--theme-primary-deep)] group-hover:text-[#2E7D8B] dark:text-[#D8B4FE] dark:group-hover:text-white group-hover:scale-110 transition-transform" />
                <span className="text-[10px] text-[var(--theme-text-secondary)] group-hover:text-[var(--theme-text-primary)] dark:text-[#D8B4FE]/70 truncate max-w-full text-center dark:group-hover:text-white font-mono">
                  {iconName}
                </span>
              </button>
            ))}
          </div>
        </div>
      </ResponsiveModal>

      {/* ======================================================== */}
      {/* MODAL 5: CONFIRMATION MODAL (REPLACES NATIVE CONFIRM) */}
      {/* ======================================================== */}
      <ResponsiveModal
        isOpen={Boolean(confirmDialog)}
        onClose={() => setConfirmDialog(null)}
        title={
          confirmDialog?.type === 'reset'
            ? 'Reset Konfigurasi Navigasi ke Default?'
            : confirmDialog?.type === 'delete_standalone'
            ? `Hapus Menu Mandiri "${confirmDialog.name}"?`
            : confirmDialog?.type === 'delete_submenu'
            ? `Hapus Submenu "${confirmDialog.name}"?`
            : 'Konfirmasi'
        }
        icon={<AlertCircle className="w-4 h-4 text-rose-500 dark:text-rose-400" />}
        variant="dark_purple"
        size="sm"
        mobileVariant="sheet"
        zIndexClass="z-60"
        footer={
          <>
            <button
              type="button"
              onClick={() => setConfirmDialog(null)}
              className="px-4 py-2 bg-[var(--theme-bg-secondary)] hover:bg-[var(--theme-border)] text-[var(--theme-text-secondary)] dark:bg-[#24133F] dark:hover:bg-[#35105E] dark:text-[#D8B4FE] font-bold rounded-xl cursor-pointer text-xs"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={executeConfirmDialog}
              className="btn-3d-crimson px-4 py-2 font-extrabold rounded-xl cursor-pointer text-xs"
            >
              Ya, Lanjutkan
            </button>
          </>
        }
      >
        <p className="text-xs text-[var(--theme-text-secondary)] dark:text-[#D8B4FE]/85 leading-relaxed">
          {confirmDialog?.type === 'reset'
            ? 'Kembalikan konfigurasi seluruh navigasi MoraJaws ke standar terbaru (Work Order Operations termasuk Report Data WO, tanpa menu Schedule standalone)? Pengaturan di Supabase PostgreSQL akan diperbarui.'
            : confirmDialog?.type === 'delete_standalone'
            ? `Menu mandiri "${confirmDialog.name}" akan dihapus dari konfigurasi navigasi. Halaman dan fungsinya tetap aman di sistem.`
            : confirmDialog?.type === 'delete_submenu'
            ? `Submenu "${confirmDialog.name}" akan dihapus dari draft konfigurasi navigasi.`
            : ''}
        </p>
      </ResponsiveModal>
    </div>
  );
};
