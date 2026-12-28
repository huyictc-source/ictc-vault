export type EntryCategory =
  | "gov_account"
  | "pin_token"
  | "api_key"
  | "secure_note";

export interface GovAccountData {
  type: "gov_account";
  systemType: string;
  url: string;
  username: string;
  password: string;
  totpSecret: string | null;
  unitRole: string;
}

export interface PinTokenData {
  type: "pin_token";
  deviceName: string;
  pin: string;
  puk: string;
  serialNumber: string;
  provider: string;
  issuedAt: string | null;
}

export interface ApiKeyData {
  type: "api_key";
  serviceName: string;
  environment: string;
  endpointUrl: string;
  apiKey: string;
  secretKey: string;
  scopes: string;
}

export interface SecureNoteData {
  type: "secure_note";
  contentMarkdown: string;
}

export type EntryData =
  | GovAccountData
  | PinTokenData
  | ApiKeyData
  | SecureNoteData;

export interface EntryPayload {
  title: string;
  favorite: boolean;
  tags: string[];
  expiresAt: string | null;
  notes: string;
  data: EntryData;
}

export interface VaultEntry {
  id: string;
  category: EntryCategory;
  payload: EntryPayload;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface AuditEvent {
  id: number;
  eventType: string;
  entryId: string | null;
  detail: string;
  createdAt: number;
}

export interface VaultMetaInfo {
  formatVersion: string;
  keyfileRequired: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface VaultStatus {
  unlocked: boolean;
  vaultPath: string | null;
  meta: VaultMetaInfo | null;
  screenCaptureGuard: boolean;
}

export interface AttachmentMeta {
  id: string;
  entryId: string;
  filename: string;
  mime: string;
  sizeBytes: number;
  sha256Plain: string;
  createdAt: number;
}

export interface TotpCode {
  code: string;
  remainingSecs: number;
  period: number;
}

export type HealthIssueKind =
  | "weak_password"
  | "reused_password"
  | "expiring_soon"
  | "expired";

export interface HealthIssue {
  entryId: string;
  entryTitle: string;
  category: string;
  kind: HealthIssueKind;
  detail: string;
}

export interface VaultHealthReport {
  score: number;
  totalEntries: number;
  weakCount: number;
  reusedCount: number;
  expiringSoonCount: number;
  expiredCount: number;
  issues: HealthIssue[];
}

export interface BackupResult {
  path: string;
  sha256: string;
  sizeBytes: number;
}

export interface ImportSummary {
  imported: number;
  skipped: number;
  errors: string[];
}

export interface PasswordGenOptions {
  length: number;
  uppercase: boolean;
  lowercase: boolean;
  digits: boolean;
  symbols: boolean;
}

export type VaultErrorCode =
  | "INVALID_CREDENTIALS"
  | "VAULT_LOCKED"
  | "VAULT_ALREADY_EXISTS"
  | "VAULT_NOT_FOUND"
  | "CRYPTO_ERROR"
  | "STORAGE_ERROR"
  | "ATTACHMENT_TOO_LARGE"
  | "INVALID_INPUT"
  | "OS_ERROR";

export interface VaultApiError {
  code: VaultErrorCode | string;
  message: string;
  detail?: string;
}

export type NavFilter =
  | "all"
  | "favorite"
  | "gov_account"
  | "pin_token"
  | "api_key"
  | "secure_note"
  | "expiring"
  | "health"
  | "audit"
  | "trash";
