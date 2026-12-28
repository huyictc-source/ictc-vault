import { describe, expect, it, vi } from "vitest";
import { createVaultStore } from "./useVaultStore";
import type { VaultApi } from "../lib/tauriApi";
import type {
  AuditEvent,
  VaultEntry,
  VaultHealthReport,
  VaultStatus,
} from "../types/vault";

const unlockedStatus: VaultStatus = {
  unlocked: true,
  vaultPath: "D:\\Vaults\\ictc.ictcvault",
  meta: {
    formatVersion: "1",
    keyfileRequired: false,
    createdAt: 1_700_000_000,
    updatedAt: 1_700_000_100,
  },
  screenCaptureGuard: true,
};

const lockedStatus: VaultStatus = {
  unlocked: false,
  vaultPath: null,
  meta: null,
  screenCaptureGuard: true,
};

const activeEntry: VaultEntry = {
  id: "entry-1",
  category: "gov_account",
  payload: {
    title: "Cổng Dịch vụ công Quốc gia",
    favorite: true,
    tags: ["dvc"],
    expiresAt: null,
    notes: "Cán bộ quản trị",
    data: {
      type: "gov_account",
      systemType: "DVC",
      url: "https://dichvucong.gov.vn",
      username: "admin_dvc",
      password: "StrongPassword!2026",
      totpSecret: null,
      unitRole: "Quản trị",
    },
  },
  createdAt: 1_700_000_000,
  updatedAt: 1_700_000_000,
  deletedAt: null,
};

const trashedEntry: VaultEntry = {
  ...activeEntry,
  id: "entry-trash-1",
  payload: {
    ...activeEntry.payload,
    title: "Tài khoản cũ đã xóa",
  },
  deletedAt: 1_700_000_500,
};

const sampleHealthReport: VaultHealthReport = {
  score: 88,
  totalEntries: 1,
  weakCount: 0,
  reusedCount: 0,
  expiringSoonCount: 1,
  expiredCount: 0,
  issues: [],
};

const sampleAuditLogs: AuditEvent[] = [
  {
    id: 1,
    eventType: "vault_unlocked",
    entryId: null,
    detail: "Mở khóa két sắt",
    createdAt: 1_700_000_200,
  },
];

function createMockApi(overrides?: Partial<VaultApi>): VaultApi {
  return {
    vaultStatus: vi.fn().mockResolvedValue(lockedStatus),
    createVault: vi.fn().mockResolvedValue(unlockedStatus),
    generateKeyfile: vi.fn().mockResolvedValue("D:\\Vaults\\key.bin"),
    unlockVault: vi.fn().mockResolvedValue(unlockedStatus),
    lockVault: vi.fn().mockResolvedValue(lockedStatus),
    changeMasterPassword: vi.fn().mockResolvedValue(unlockedStatus),
    listEntries: vi
      .fn()
      .mockImplementation(async (includeDeleted: boolean) =>
        includeDeleted ? [activeEntry, trashedEntry] : [activeEntry]
      ),
    upsertEntry: vi.fn().mockImplementation(async (entry: VaultEntry) => entry),
    softDeleteEntry: vi.fn().mockResolvedValue(undefined),
    restoreEntry: vi.fn().mockResolvedValue(undefined),
    purgeEntry: vi.fn().mockResolvedValue(undefined),
    generatePassword: vi.fn().mockResolvedValue("Generated#Pass2026"),
    generatePin: vi.fn().mockResolvedValue("482910"),
    generateApiToken: vi.fn().mockResolvedValue("abcdef0123456789"),
    generateTotp: vi
      .fn()
      .mockResolvedValue({ code: "123456", remainingSecs: 25, period: 30 }),
    listAttachments: vi.fn().mockResolvedValue([]),
    addAttachmentFromPath: vi.fn().mockRejectedValue(new Error("unused")),
    exportAttachmentToPath: vi.fn().mockResolvedValue("D:\\out.pdf"),
    deleteAttachment: vi.fn().mockResolvedValue(undefined),
    getHealthReport: vi.fn().mockResolvedValue(sampleHealthReport),
    getAuditLogs: vi.fn().mockResolvedValue(sampleAuditLogs),
    copySecretWithAutoclear: vi.fn().mockResolvedValue(20),
    setScreenCaptureGuard: vi
      .fn()
      .mockImplementation(async (enabled: boolean) => enabled),
    createBackup: vi
      .fn()
      .mockResolvedValue({ path: "D:\\bak.ictcvault", sha256: "abc", sizeBytes: 1024 }),
    importCsvFromPath: vi
      .fn()
      .mockResolvedValue({ imported: 2, skipped: 0, errors: [] }),
    ...overrides,
  };
}

describe("useVaultStore (Review Focus #5: zero plaintext after lock)", () => {
  it("loads entries on unlock and completely clears sensitive state on lockVault()", async () => {
    const api = createMockApi();
    const store = createVaultStore(api);

    await store.unlockVault("D:\\Vaults\\ictc.ictcvault", "MasterPass!2026");

    let state = store.getState();
    expect(state.isUnlocked).toBe(true);
    expect(state.entries).toHaveLength(1);
    expect(state.entries[0]?.id).toBe("entry-1");
    expect(state.trashEntries).toHaveLength(1);
    expect(state.trashEntries[0]?.id).toBe("entry-trash-1");

    store.selectEntry("entry-1");
    store.setSearchQuery("cong dich vu");
    await store.refreshHealthReport();
    await store.refreshAuditLogs();

    state = store.getState();
    expect(state.selectedEntryId).toBe("entry-1");
    expect(state.searchQuery).toBe("cong dich vu");
    expect(state.healthReport).toEqual(sampleHealthReport);
    expect(state.auditLogs).toEqual(sampleAuditLogs);

    await store.lockVault();

    state = store.getState();
    expect(state.isUnlocked).toBe(false);
    expect(state.entries).toEqual([]);
    expect(state.trashEntries).toEqual([]);
    expect(state.selectedEntryId).toBeNull();
    expect(state.healthReport).toBeNull();
    expect(state.auditLogs).toEqual([]);
    expect(state.searchQuery).toBe("");
    expect(state.status?.unlocked).toBe(false);
  });

  it("clears in-memory state on lockVault() even if IPC fails", async () => {
    const api = createMockApi({
      lockVault: vi.fn().mockRejectedValue(new Error("IPC error")),
    });
    const store = createVaultStore(api);

    await store.unlockVault("D:\\Vaults\\ictc.ictcvault", "MasterPass!2026");
    store.selectEntry("entry-1");
    store.setSearchQuery("secret");

    await store.lockVault();

    const state = store.getState();
    expect(state.isUnlocked).toBe(false);
    expect(state.entries).toEqual([]);
    expect(state.trashEntries).toEqual([]);
    expect(state.selectedEntryId).toBeNull();
    expect(state.healthReport).toBeNull();
    expect(state.auditLogs).toEqual([]);
    expect(state.searchQuery).toBe("");
  });

  it("copies secret via IPC and emits toast with autoclear countdown", async () => {
    const api = createMockApi();
    const store = createVaultStore(api);

    await store.unlockVault("D:\\Vaults\\ictc.ictcvault", "MasterPass!2026");
    await store.copySecret("StrongPassword!2026", "entry-1", "Mật khẩu");

    expect(api.copySecretWithAutoclear).toHaveBeenCalledWith(
      "StrongPassword!2026",
      "entry-1",
      "Mật khẩu",
      20
    );

    const toast = store.getState().toast;
    expect(toast).not.toBeNull();
    expect(toast?.countdownSecs).toBe(20);
    expect(toast?.tone).toBe("success");
  });
});
