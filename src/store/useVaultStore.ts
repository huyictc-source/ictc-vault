import { useSyncExternalStore } from "react";
import { tauriApi, type VaultApi } from "../lib/tauriApi";
import type {
  AuditEvent,
  NavFilter,
  VaultEntry,
  VaultHealthReport,
  VaultStatus,
} from "../types/vault";

export interface VaultToast {
  id: number;
  message: string;
  countdownSecs?: number;
  tone: "info" | "success" | "error";
}

export interface VaultStoreState {
  status: VaultStatus | null;
  isUnlocked: boolean;
  entries: VaultEntry[];
  trashEntries: VaultEntry[];
  selectedEntryId: string | null;
  activeFilter: NavFilter;
  searchQuery: string;
  healthReport: VaultHealthReport | null;
  auditLogs: AuditEvent[];
  autoLockMinutes: number;
  clipboardClearSecs: number;
  toast: VaultToast | null;
}

export interface VaultStoreActions {
  initStatus(): Promise<VaultStatus>;
  createVault(
    path: string,
    password: string,
    keyfilePath?: string | null
  ): Promise<VaultStatus>;
  unlockVault(
    path: string,
    password: string,
    keyfilePath?: string | null
  ): Promise<VaultStatus>;
  lockVault(): Promise<void>;
  refreshEntries(): Promise<void>;
  refreshHealthReport(): Promise<VaultHealthReport>;
  refreshAuditLogs(limit?: number): Promise<AuditEvent[]>;
  selectEntry(id: string | null): void;
  setFilter(filter: NavFilter): void;
  setSearchQuery(q: string): void;
  upsertEntry(entry: VaultEntry): Promise<VaultEntry>;
  softDeleteEntry(id: string): Promise<void>;
  restoreEntry(id: string): Promise<void>;
  purgeEntry(id: string): Promise<void>;
  copySecret(
    secret: string,
    entryId: string | null,
    fieldLabel: string
  ): Promise<number>;
  setScreenCaptureGuard(enabled: boolean): Promise<boolean>;
  setAutoLockMinutes(min: number): void;
  setClipboardClearSecs(secs: number): void;
  showToast(
    message: string,
    tone?: VaultToast["tone"],
    countdownSecs?: number
  ): void;
  dismissToast(): void;
}

export interface VaultStore extends VaultStoreActions {
  getState(): VaultStoreState;
  subscribe(listener: () => void): () => void;
}

function createInitialState(): VaultStoreState {
  return {
    status: null,
    isUnlocked: false,
    entries: [],
    trashEntries: [],
    selectedEntryId: null,
    activeFilter: "all",
    searchQuery: "",
    healthReport: null,
    auditLogs: [],
    autoLockMinutes: 5,
    clipboardClearSecs: 20,
    toast: null,
  };
}

export function createVaultStore(api: VaultApi = tauriApi): VaultStore {
  let state: VaultStoreState = createInitialState();
  const listeners = new Set<() => void>();
  let nextToastId = 1;

  const emit = () => {
    for (const listener of listeners) {
      listener();
    }
  };

  const setState = (partial: Partial<VaultStoreState>) => {
    state = { ...state, ...partial };
    emit();
  };

  const splitEntries = (all: VaultEntry[]) => {
    const entries: VaultEntry[] = [];
    const trashEntries: VaultEntry[] = [];
    for (const item of all) {
      if (item.deletedAt === null) {
        entries.push(item);
      } else {
        trashEntries.push(item);
      }
    }
    return { entries, trashEntries };
  };

  const refreshEntries = async (): Promise<void> => {
    const all = await api.listEntries(true);
    const { entries, trashEntries } = splitEntries(all);
    const stillExists =
      state.selectedEntryId !== null &&
      (entries.some((e) => e.id === state.selectedEntryId) ||
        trashEntries.some((e) => e.id === state.selectedEntryId));
    setState({
      entries,
      trashEntries,
      selectedEntryId: stillExists ? state.selectedEntryId : null,
    });
  };

  const showToast: VaultStoreActions["showToast"] = (
    message,
    tone = "info",
    countdownSecs
  ) => {
    setState({
      toast: {
        id: nextToastId++,
        message,
        tone,
        countdownSecs,
      },
    });
  };

  const dismissToast = () => {
    if (state.toast !== null) {
      setState({ toast: null });
    }
  };

  const clearUnlockedMemory = (lockedStatus: VaultStatus | null) => {
    setState({
      status: lockedStatus,
      isUnlocked: false,
      entries: [],
      trashEntries: [],
      selectedEntryId: null,
      healthReport: null,
      auditLogs: [],
      searchQuery: "",
      activeFilter: "all",
      toast: null,
    });
  };

  const initStatus = async (): Promise<VaultStatus> => {
    const status = await api.vaultStatus();
    if (status.unlocked) {
      setState({ status, isUnlocked: true });
      await refreshEntries();
    } else {
      clearUnlockedMemory(status);
    }
    return status;
  };

  const createVault = async (
    path: string,
    password: string,
    keyfilePath: string | null = null
  ): Promise<VaultStatus> => {
    const status = await api.createVault(path, password, keyfilePath);
    setState({
      status,
      isUnlocked: status.unlocked,
      entries: [],
      trashEntries: [],
      selectedEntryId: null,
      healthReport: null,
      auditLogs: [],
      searchQuery: "",
      activeFilter: "all",
    });
    if (status.unlocked) {
      await refreshEntries();
    }
    return status;
  };

  const unlockVault = async (
    path: string,
    password: string,
    keyfilePath: string | null = null
  ): Promise<VaultStatus> => {
    const status = await api.unlockVault(path, password, keyfilePath);
    setState({
      status,
      isUnlocked: status.unlocked,
      selectedEntryId: null,
      healthReport: null,
      auditLogs: [],
      searchQuery: "",
      activeFilter: "all",
    });
    if (status.unlocked) {
      await refreshEntries();
    }
    return status;
  };

  const lockVault = async (): Promise<void> => {
    let lockedStatus: VaultStatus = {
      unlocked: false,
      vaultPath: null,
      meta: null,
      screenCaptureGuard: state.status?.screenCaptureGuard ?? true,
    };
    try {
      lockedStatus = await api.lockVault();
    } catch {
      // Always wipe sensitive frontend state even if backend lock IPC fails.
    } finally {
      clearUnlockedMemory(lockedStatus);
    }
  };

  const refreshHealthReport = async (): Promise<VaultHealthReport> => {
    const report = await api.getHealthReport();
    setState({ healthReport: report });
    return report;
  };

  const refreshAuditLogs = async (limit?: number): Promise<AuditEvent[]> => {
    const logs = await api.getAuditLogs(limit ?? null);
    setState({ auditLogs: logs });
    return logs;
  };

  const selectEntry = (id: string | null) => {
    setState({ selectedEntryId: id });
  };

  const setFilter = (filter: NavFilter) => {
    setState({ activeFilter: filter });
  };

  const setSearchQuery = (q: string) => {
    setState({ searchQuery: q });
  };

  const upsertEntry = async (entry: VaultEntry): Promise<VaultEntry> => {
    const saved = await api.upsertEntry(entry);
    await refreshEntries();
    setState({ selectedEntryId: saved.id });
    return saved;
  };

  const softDeleteEntry = async (id: string): Promise<void> => {
    await api.softDeleteEntry(id);
    await refreshEntries();
  };

  const restoreEntry = async (id: string): Promise<void> => {
    await api.restoreEntry(id);
    await refreshEntries();
  };

  const purgeEntry = async (id: string): Promise<void> => {
    await api.purgeEntry(id);
    await refreshEntries();
  };

  const copySecret = async (
    secret: string,
    entryId: string | null,
    fieldLabel: string
  ): Promise<number> => {
    const secs = await api.copySecretWithAutoclear(
      secret,
      entryId,
      fieldLabel,
      state.clipboardClearSecs
    );
    showToast(
      `Đã sao chép ${fieldLabel} — tự xóa clipboard sau ${secs}s`,
      "success",
      secs
    );
    return secs;
  };

  const setScreenCaptureGuard = async (enabled: boolean): Promise<boolean> => {
    const applied = await api.setScreenCaptureGuard(enabled);
    if (state.status) {
      setState({
        status: {
          ...state.status,
          screenCaptureGuard: applied,
        },
      });
    }
    return applied;
  };

  const setAutoLockMinutes = (min: number) => {
    const clamped = Math.max(1, Math.min(120, Math.round(min)));
    setState({ autoLockMinutes: clamped });
  };

  const setClipboardClearSecs = (secs: number) => {
    const clamped = Math.max(5, Math.min(300, Math.round(secs)));
    setState({ clipboardClearSecs: clamped });
  };

  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    initStatus,
    createVault,
    unlockVault,
    lockVault,
    refreshEntries,
    refreshHealthReport,
    refreshAuditLogs,
    selectEntry,
    setFilter,
    setSearchQuery,
    upsertEntry,
    softDeleteEntry,
    restoreEntry,
    purgeEntry,
    copySecret,
    setScreenCaptureGuard,
    setAutoLockMinutes,
    setClipboardClearSecs,
    showToast,
    dismissToast,
  };
}

export const vaultStore = createVaultStore();

export function useVaultStore(): VaultStoreState & VaultStoreActions {
  const snapshot = useSyncExternalStore(
    vaultStore.subscribe,
    vaultStore.getState,
    vaultStore.getState
  );

  return {
    ...snapshot,
    initStatus: vaultStore.initStatus,
    createVault: vaultStore.createVault,
    unlockVault: vaultStore.unlockVault,
    lockVault: vaultStore.lockVault,
    refreshEntries: vaultStore.refreshEntries,
    refreshHealthReport: vaultStore.refreshHealthReport,
    refreshAuditLogs: vaultStore.refreshAuditLogs,
    selectEntry: vaultStore.selectEntry,
    setFilter: vaultStore.setFilter,
    setSearchQuery: vaultStore.setSearchQuery,
    upsertEntry: vaultStore.upsertEntry,
    softDeleteEntry: vaultStore.softDeleteEntry,
    restoreEntry: vaultStore.restoreEntry,
    purgeEntry: vaultStore.purgeEntry,
    copySecret: vaultStore.copySecret,
    setScreenCaptureGuard: vaultStore.setScreenCaptureGuard,
    setAutoLockMinutes: vaultStore.setAutoLockMinutes,
    setClipboardClearSecs: vaultStore.setClipboardClearSecs,
    showToast: vaultStore.showToast,
    dismissToast: vaultStore.dismissToast,
  };
}
