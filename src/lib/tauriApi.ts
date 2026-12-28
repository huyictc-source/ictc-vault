import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import type {
  AttachmentMeta,
  AuditEvent,
  BackupResult,
  ImportSummary,
  PasswordGenOptions,
  TotpCode,
  VaultApiError,
  VaultEntry,
  VaultHealthReport,
  VaultStatus,
} from "../types/vault";

export interface VaultApi {
  vaultStatus(): Promise<VaultStatus>;
  createVault(
    path: string,
    password: string,
    keyfilePath?: string | null
  ): Promise<VaultStatus>;
  generateKeyfile(destPath: string): Promise<string>;
  unlockVault(
    path: string,
    password: string,
    keyfilePath?: string | null
  ): Promise<VaultStatus>;
  lockVault(): Promise<VaultStatus>;
  changeMasterPassword(
    newPassword: string,
    newKeyfilePath?: string | null
  ): Promise<VaultStatus>;
  listEntries(includeDeleted: boolean): Promise<VaultEntry[]>;
  upsertEntry(entry: VaultEntry): Promise<VaultEntry>;
  softDeleteEntry(id: string): Promise<void>;
  restoreEntry(id: string): Promise<void>;
  purgeEntry(id: string): Promise<void>;
  generatePassword(opts: PasswordGenOptions): Promise<string>;
  generatePin(length: number): Promise<string>;
  generateApiToken(byteLen: number): Promise<string>;
  generateTotp(secret: string): Promise<TotpCode>;
  listAttachments(entryId: string): Promise<AttachmentMeta[]>;
  addAttachmentFromPath(
    entryId: string,
    filePath: string
  ): Promise<AttachmentMeta>;
  exportAttachmentToPath(
    attachmentId: string,
    destPath: string
  ): Promise<string>;
  deleteAttachment(attachmentId: string): Promise<void>;
  getHealthReport(): Promise<VaultHealthReport>;
  getAuditLogs(limit?: number | null): Promise<AuditEvent[]>;
  copySecretWithAutoclear(
    secret: string,
    entryId: string | null,
    fieldLabel: string,
    clearAfterSecs?: number | null
  ): Promise<number>;
  setScreenCaptureGuard(enabled: boolean): Promise<boolean>;
  createBackup(destPath: string): Promise<BackupResult>;
  importCsvFromPath(csvPath: string): Promise<ImportSummary>;
}

export const tauriApi: VaultApi = {
  vaultStatus: () => invoke<VaultStatus>("vault_status"),

  createVault: (path, password, keyfilePath = null) =>
    invoke<VaultStatus>("create_vault", {
      path,
      password,
      keyfilePath: keyfilePath || null,
    }),

  generateKeyfile: (destPath) =>
    invoke<string>("generate_keyfile", { destPath }),

  unlockVault: (path, password, keyfilePath = null) =>
    invoke<VaultStatus>("unlock_vault", {
      path,
      password,
      keyfilePath: keyfilePath || null,
    }),

  lockVault: () => invoke<VaultStatus>("lock_vault"),

  changeMasterPassword: (newPassword, newKeyfilePath = null) =>
    invoke<VaultStatus>("change_master_password", {
      newPassword,
      newKeyfilePath: newKeyfilePath || null,
    }),

  listEntries: (includeDeleted) =>
    invoke<VaultEntry[]>("list_entries", { includeDeleted }),

  upsertEntry: (entry) => invoke<VaultEntry>("upsert_entry", { entry }),

  softDeleteEntry: (id) => invoke<void>("soft_delete_entry", { id }),

  restoreEntry: (id) => invoke<void>("restore_entry", { id }),

  purgeEntry: (id) => invoke<void>("purge_entry", { id }),

  generatePassword: (opts) => invoke<string>("generate_password_cmd", { opts }),

  generatePin: (length) => invoke<string>("generate_pin_cmd", { length }),

  generateApiToken: (byteLen) =>
    invoke<string>("generate_api_token_cmd", { byteLen }),

  generateTotp: (secret) => invoke<TotpCode>("generate_totp_cmd", { secret }),

  listAttachments: (entryId) =>
    invoke<AttachmentMeta[]>("list_attachments_cmd", { entryId }),

  addAttachmentFromPath: (entryId, filePath) =>
    invoke<AttachmentMeta>("add_attachment_from_path", { entryId, filePath }),

  exportAttachmentToPath: (attachmentId, destPath) =>
    invoke<string>("export_attachment_to_path", { attachmentId, destPath }),

  deleteAttachment: (attachmentId) =>
    invoke<void>("delete_attachment_cmd", { attachmentId }),

  getHealthReport: () => invoke<VaultHealthReport>("get_health_report"),

  getAuditLogs: (limit = null) =>
    invoke<AuditEvent[]>("get_audit_logs", { limit }),

  copySecretWithAutoclear: (
    secret,
    entryId,
    fieldLabel,
    clearAfterSecs = null
  ) =>
    invoke<number>("copy_secret_with_autoclear", {
      secret,
      entryId,
      fieldLabel,
      clearAfterSecs,
    }),

  setScreenCaptureGuard: (enabled) =>
    invoke<boolean>("set_screen_capture_guard", { enabled }),

  createBackup: (destPath) =>
    invoke<BackupResult>("create_backup_cmd", { destPath }),

  importCsvFromPath: (csvPath) =>
    invoke<ImportSummary>("import_csv_from_path", { csvPath }),
};

function normalizeDialogPath(result: string | string[] | null): string | null {
  if (typeof result === "string" && result.trim().length > 0) {
    return result;
  }
  return null;
}

export async function pickVaultFile(): Promise<string | null> {
  const result = await open({
    title: "Chọn tệp két sắt ICTC Vault",
    multiple: false,
    directory: false,
    filters: [{ name: "ICTC Vault", extensions: ["ictcvault"] }],
  });
  return normalizeDialogPath(result);
}

export async function saveVaultFile(): Promise<string | null> {
  const result = await save({
    title: "Tạo tệp két sắt mới",
    defaultPath: "ictc-vault.ictcvault",
    filters: [{ name: "ICTC Vault", extensions: ["ictcvault"] }],
  });
  return normalizeDialogPath(result);
}

export async function pickKeyfile(): Promise<string | null> {
  const result = await open({
    title: "Chọn tệp khóa Keyfile 2FA",
    multiple: false,
    directory: false,
    filters: [
      { name: "Keyfile", extensions: ["key", "bin", "keyfile"] },
      { name: "Tất cả tệp", extensions: ["*"] },
    ],
  });
  return normalizeDialogPath(result);
}

export async function saveKeyfile(): Promise<string | null> {
  const result = await save({
    title: "Lưu tệp khóa Keyfile 256-bit mới",
    defaultPath: "ictc-vault.key",
    filters: [
      { name: "Keyfile", extensions: ["key", "bin"] },
      { name: "Tất cả tệp", extensions: ["*"] },
    ],
  });
  return normalizeDialogPath(result);
}

export async function pickAttachmentFile(): Promise<string | null> {
  const result = await open({
    title: "Chọn tệp đính kèm (tối đa 10 MiB)",
    multiple: false,
    directory: false,
  });
  return normalizeDialogPath(result);
}

export async function saveAttachmentFile(
  defaultName: string
): Promise<string | null> {
  const result = await save({
    title: "Xuất tệp đính kèm",
    defaultPath: defaultName,
  });
  return normalizeDialogPath(result);
}

export async function pickCsvFile(): Promise<string | null> {
  const result = await open({
    title: "Chọn tệp CSV từ trình duyệt / KeePass",
    multiple: false,
    directory: false,
    filters: [{ name: "CSV", extensions: ["csv"] }],
  });
  return normalizeDialogPath(result);
}

const ERROR_CODE_MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS:
    "Mật khẩu chính hoặc tệp khóa Keyfile không chính xác.",
  VAULT_LOCKED: "Két sắt đang bị khóa. Vui lòng mở khóa lại.",
  VAULT_ALREADY_EXISTS: "Tệp két sắt đã tồn tại tại đường dẫn đã chọn.",
  VAULT_NOT_FOUND: "Không tìm thấy tệp két sắt tại đường dẫn đã chọn.",
  ATTACHMENT_TOO_LARGE: "Tệp đính kèm vượt quá giới hạn tối đa 10 MiB.",
};

function isVaultApiError(value: unknown): value is VaultApiError {
  return (
    typeof value === "object" &&
    value !== null &&
    "code" in value &&
    typeof (value as { code: unknown }).code === "string" &&
    "message" in value &&
    typeof (value as { message: unknown }).message === "string"
  );
}

export function formatVaultError(err: unknown): string {
  if (isVaultApiError(err)) {
    const mapped = ERROR_CODE_MESSAGES[err.code];
    if (mapped) {
      return mapped;
    }
    return err.message;
  }

  if (typeof err === "string") {
    try {
      const parsed: unknown = JSON.parse(err);
      if (isVaultApiError(parsed)) {
        return ERROR_CODE_MESSAGES[parsed.code] ?? parsed.message;
      }
    } catch {
      // Plain string error from Tauri or JS
    }
    return err.trim() || "Đã xảy ra lỗi không xác định.";
  }

  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message;
  }

  return "Đã xảy ra lỗi không xác định trong quá trình xử lý.";
}
