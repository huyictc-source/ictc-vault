# ICTC Vault Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Xây dựng ứng dụng desktop **ICTC Vault** (Offline-first, mã hóa cục bộ bằng Rust + Tauri v2 + React 19) để lưu trữ an toàn mật khẩu tài khoản công vụ, mã PIN/chứng thư số, khóa API và ghi chú mật trên Windows.

**Architecture:** Kiến trúc 2 lớp tách biệt hoàn toàn qua Tauri IPC: lớp lõi **Rust** (`src-tauri/src/`) đảm nhiệm toàn bộ mật mã (Envelope Encryption với Argon2id + AES-256-GCM + `zeroize`), lưu trữ SQLite (`.ictcvault` với `secure_delete = ON`), tính TOTP, đánh giá sức khỏe mật khẩu và bảo mật Win32 (chống chụp màn hình, bảo vệ clipboard, khóa phiên). Lớp giao diện **React 19 + TypeScript + Tailwind CSS v4** (`src/`) chỉ hiển thị dữ liệu khi két đang mở, không lưu trữ bí mật lâu dài và bị khóa mạng bởi CSP.

**Tech Stack:** Tauri v2, Rust 1.101+, `argon2`, `aes-gcm`, `zeroize`, `rand`, `sha2`, `rusqlite` (bundled), `totp-rs`, `windows` (Win32 API), React 19, TypeScript, Vite, Tailwind CSS v4, Vitest.

**Spec:** [2026-12-28-ictc-vault-design.md](file:///d:/Du_an/ICTC%20Vault/docs/superpowers/specs/2026-12-28-ictc-vault-design.md)

## Global Constraints

- Nền tảng ưu tiên: Windows 10/11 x64; mã lõi Rust tách riêng phần Win32 qua `#[cfg(target_os = "windows")]` để biên dịch được đa nền tảng.
- Zero-Network: Tauri CSP bắt buộc chặn mọi kết nối ngoài (`default-src 'self'; connect-src 'self' ipc: http://ipc.localhost;`).
- Mật mã: Argon2id (`m_cost = 65536`, `t_cost = 3`, `p_cost = 4`, `salt = 32B`), AES-256-GCM (`nonce = 12B` từ `OsRng`, có AAD), xóa trắng khóa bằng `zeroize`.
- Khoá giải mã (`KEK`, `DEK`) không bao giờ đi qua Tauri IPC sang Frontend.
- Giới hạn tệp đính kèm: tối đa `10_485_760` bytes (10 MiB).
- Ngôn ngữ UI: Tiếng Việt mặc định, hỗ trợ tìm kiếm không dấu tiếng Việt.

## Review Focus

1. **Sai Master Password hoặc thiếu/sai Keyfile khi mở két:** Phải trả lỗi rõ ràng (`InvalidCredentials`), ghi `audit_events` (`unlock_fail`), không rò rỉ thông tin phân biệt sai password hay hỏng ciphertext, và không giữ trạng thái mở khóa một phần. *(Pinned in Task 3)*
2. **Ghi đè hoặc tráo đổi bản ghi trong file `.ictcvault` (tampering):** Sửa 1 byte trong `ciphertext` hoặc tráo `ciphertext` giữa 2 `entry_id` phải bị AES-256-GCM AAD từ chối giải mã. *(Pinned in Task 2 & Task 4)*
3. **Clipboard bị người dùng copy nội dung khác trước khi hết giờ đếm ngược:** Bộ tự xóa clipboard sau 20 giây CHỈ được xóa nếu nội dung clipboard hiện tại vẫn khớp mã băm của bí mật đã copy (không xóa nhầm dữ liệu người dùng vừa copy). *(Pinned in Task 6)*
4. **Tệp đính kèm vượt quá 10 MiB hoặc nhập CSV lỗi định dạng / chứa ký tự tiếng Việt có dấu:** Phải từ chối tệp > 10 MiB trước khi mã hóa; bộ nhập CSV phải xử lý đúng UTF-8 BOM, dấu phẩy trong ngoặc kép và bỏ qua dòng lỗi mà không làm hỏng két. *(Pinned in Task 5 & Task 8)*
5. **Khóa két (Auto-lock / khóa thủ công) khi đang xem bí mật:** Phải xóa `DEK` khỏi Rust state (`Zeroize`), mọi lệnh IPC đọc/ghi sau đó phải trả `VaultLocked`, và UI phải xóa toàn bộ state bí mật khỏi bộ nhớ ngay lập tức. *(Pinned in Task 3 & Task 7)*

---

## File Structure

```text
d:\Du_an\ICTC Vault\
├── package.json
├── vite.config.ts
├── tsconfig.json
├── index.html
├── src/
│   ├── main.tsx
│   ├── App.tsx
│   ├── index.css
│   ├── types/vault.ts                    # Kiểu dữ liệu TS khớp 1-1 với Rust IPC DTOs
│   ├── lib/
│   │   ├── tauriApi.ts                   # Wrapper gọi Tauri invoke() có kiểu mạnh
│   │   └── vietnameseSearch.ts           # Chuẩn hóa & tìm kiếm tiếng Việt không dấu
│   ├── store/useVaultStore.ts            # State UI (reset sạch khi khóa két)
│   └── components/
│       ├── LockScreen.tsx                # Màn hình tạo mới / mở khóa két (+ chọn Keyfile)
│       ├── Sidebar.tsx                   # Điều hướng 4 nhóm công vụ, Sức khỏe, Nhật ký, Thùng rác
│       ├── EntryList.tsx                 # Danh sách bản ghi + tìm kiếm Ctrl+K
│       ├── EntryDetail.tsx               # Chi tiết bản ghi, TOTP realtime, Copy đếm ngược 20s
│       ├── EntryFormModal.tsx            # Form tạo/sửa theo 4 template chuyên biệt + Generator
│       ├── HealthDashboard.tsx           # Bảng điểm sức khỏe mật khẩu & cảnh báo hết hạn
│       ├── AuditLogView.tsx              # Xem nhật ký bảo mật cục bộ
│       └── SettingsModal.tsx             # Đổi mật khẩu, chống chụp màn hình, auto-lock, sao lưu/nhập CSV
└── src-tauri/
    ├── Cargo.toml
    ├── tauri.conf.json                   # Cấu hình CSP Zero-Network, window, bundle MSI/Portable
    ├── build.rs
    └── src/
        ├── main.rs
        ├── lib.rs                        # Khởi tạo Tauri app, AppState, đăng ký commands
        ├── error.rs                      # VaultError (thiserror + Serialize cho IPC)
        ├── crypto/
        │   ├── mod.rs
        │   ├── kdf.rs                    # Argon2id + Keyfile SHA-256 mixing
        │   ├── cipher.rs                 # AES-256-GCM encrypt/decrypt + Envelope wrap/unwrap
        │   └── generator.rs              # CSPRNG password / PIN / API token + tính entropy
        ├── models/
        │   ├── mod.rs
        │   ├── entry.rs                  # 4 loại bản ghi (GovAccount, PinToken, ApiKey, SecureNote)
        │   └── health.rs                 # Báo cáo sức khỏe mật khẩu & cảnh báo hết hạn
        ├── storage/
        │   ├── mod.rs
        │   ├── db.rs                     # SQLite (.ictcvault) schema, CRUD mã hóa từng dòng, WAL
        │   ├── attachments.rs            # Lưu/đọc tệp đính kèm mã hóa (<= 10 MiB)
        │   └── backup.rs                 # Sao lưu nguyên tử + SHA-256, nhập CSV Chrome/Edge/KeePass
        ├── security/
        │   ├── mod.rs
        │   ├── totp.rs                   # Tính mã TOTP RFC 6238 + thời gian còn lại
        │   ├── clipboard.rs              # Copy bảo vệ Win32 + auto-clear theo hash
        │   └── win_hardening.rs          # WDA_EXCLUDEFROMCAPTURE + cấu hình cửa sổ Windows
        └── commands/
            ├── mod.rs
            ├── vault_cmd.rs              # create, unlock, lock, change_master_password, status
            ├── entry_cmd.rs              # list, get, create, update, delete, restore, generate_totp
            ├── attachment_cmd.rs         # add, get, delete attachment
            ├── health_cmd.rs             # get_health_report, get_audit_logs
            └── system_cmd.rs             # copy_secret, set_screen_capture_guard, backup, import_csv
```

---

### Task 1: Khởi tạo dự án Tauri v2 + Rust + React 19 + CSP Zero-Network

**Files:**
- Create: `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `src/main.tsx`, `src/App.tsx`, `src/index.css`
- Create: `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `src-tauri/build.rs`, `src-tauri/src/main.rs`, `src-tauri/src/lib.rs`, `src-tauri/src/error.rs`

**Interfaces:**
- Produces: `VaultError` enum trong `src-tauri/src/error.rs` (implements `thiserror::Error`, `serde::Serialize`) với các biến thể: `InvalidCredentials`, `VaultLocked`, `VaultAlreadyExists`, `VaultNotFound`, `CryptoError(String)`, `StorageError(String)`, `AttachmentTooLarge`, `InvalidInput(String)`, `OsError(String)`.

- [ ] **Step 1: Khởi tạo Git repo và cấu trúc project Tauri v2 + React 19 + Tailwind CSS v4**
  Tạo `package.json` (react 19, react-dom 19, `@tauri-apps/api`, `lucide-react`, `tailwindcss` v4, `vite`, `vitest`, `typescript`) và `src-tauri/Cargo.toml` (`tauri` v2, `serde`, `serde_json`, `thiserror`, `argon2`, `aes-gcm`, `zeroize`, `rand`, `sha2`, `rusqlite` với feature `bundled`, `uuid`, `chrono`, `totp-rs`, `csv`, `arboard`, và `windows` dưới `[target.'cfg(windows)'.dependencies]`).
- [ ] **Step 2: Cấu hình Zero-Network CSP trong `src-tauri/tauri.conf.json`**
  Thiết lập `app.security.csp` = `"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' ipc: http://ipc.localhost;"`, tiêu đề cửa sổ `"ICTC Vault — Két sắt Bảo mật"`, kích thước mặc định `1200x780`, tối thiểu `960x640`.
- [ ] **Step 3: Viết test kiểm tra serialize `VaultError` trong `src-tauri/src/error.rs`**
  Đảm bảo `VaultError::InvalidCredentials` và `VaultError::VaultLocked` serialize ra JSON có mã lỗi ổn định để frontend xử lý.
- [ ] **Step 4: Cài dependencies và chạy kiểm tra biên dịch**
  Run: `npm install` và `cargo test --manifest-path src-tauri/Cargo.toml`
  Expected: `npm install` thành công và `cargo test` PASS.
- [ ] **Step 5: Commit**
  `git add . && git commit -m "chore: scaffold Tauri v2 + React 19 + Rust project with zero-network CSP"`

---

### Task 2: Lõi mật mã Rust — KDF (Argon2id + Keyfile), Envelope Encryption & Generator

**Files:**
- Create: `src-tauri/src/crypto/mod.rs`
- Create: `src-tauri/src/crypto/kdf.rs`
- Create: `src-tauri/src/crypto/cipher.rs`
- Create: `src-tauri/src/crypto/generator.rs`

**Interfaces:**
- Consumes: `VaultError` từ `crate::error`
- Produces:
  - `SecretKey([u8; 32])` (implements `Zeroize`, `ZeroizeOnDrop`)
  - `KdfParams { m_cost: u32, t_cost: u32, p_cost: u32 }` (mặc định `65536, 3, 4`)
  - `derive_kek(password: &str, keyfile_bytes: Option<&[u8]>, salt: &[u8; 32], params: &KdfParams) -> Result<SecretKey, VaultError>`
  - `generate_dek() -> SecretKey`
  - `encrypt_aead(key: &SecretKey, plaintext: &[u8], aad: &[u8]) -> Result<(Vec<u8>, [u8; 12]), VaultError>`
  - `decrypt_aead(key: &SecretKey, ciphertext: &[u8], nonce: &[u8; 12], aad: &[u8]) -> Result<Vec<u8>, VaultError>`
  - `generate_password(opts: &PasswordGenOptions) -> String` và `calculate_entropy_bits(password: &str) -> f64`

- [ ] **Step 1: Viết bộ unit test cho `kdf.rs`, `cipher.rs`, `generator.rs`**
  Gồm các test:
  - `test_argon2id_deterministic_and_keyfile_changes_kek`: cùng password + salt cho cùng KEK; thêm keyfile cho KEK khác.
  - `test_envelope_wrap_unwrap_and_tamper_rejected` *(Review Focus #2)*: bọc `DEK` bằng `KEK`, mở bọc thành công; sửa 1 byte ciphertext hoặc đổi AAD (`entry_id` khác) bắt buộc trả `Err(VaultError::CryptoError(_))`.
  - `test_generator_respects_charset_length_and_entropy`: sinh mật khẩu độ dài 24, PIN 6 số, kiểm tra entropy của `"123456"` < 25 bit và mật khẩu sinh ngẫu nhiên 20 ký tự > 100 bit.
- [ ] **Step 2: Chạy test xác nhận fail trước khi cài đặt**
  Run: `cargo test --manifest-path src-tauri/Cargo.toml crypto::`
  Expected: FAIL (chưa cài đặt hàm).
- [ ] **Step 3: Cài đặt `kdf.rs`, `cipher.rs`, `generator.rs`**
  Dùng `argon2::Argon2` (`Algorithm::Argon2id`, `Version::V0x13`), trộn `keyfile_bytes` bằng `SHA-256(password || 0x00 || SHA-256(keyfile))` trước khi đưa vào Argon2id, `aes_gcm::Aes256Gcm` với `OsRng` sinh nonce 12 byte, bọc toàn bộ khóa bằng `ZeroizeOnDrop`.
- [ ] **Step 4: Chạy test xác nhận PASS**
  Run: `cargo test --manifest-path src-tauri/Cargo.toml crypto::`
  Expected: PASS toàn bộ test.
- [ ] **Step 5: Commit**
  `git add src-tauri/src/crypto && git commit -m "feat(crypto): add Argon2id KDF, AES-256-GCM envelope encryption, and CSPRNG generator"`

---

### Task 3: Mô hình dữ liệu & Lưu trữ SQLite mã hóa cục bộ (`.ictcvault`)

**Files:**
- Create: `src-tauri/src/models/mod.rs`
- Create: `src-tauri/src/models/entry.rs`
- Create: `src-tauri/src/storage/mod.rs`
- Create: `src-tauri/src/storage/db.rs`

**Interfaces:**
- Consumes: `crypto::{SecretKey, KdfParams, derive_kek, generate_dek, encrypt_aead, decrypt_aead}`
- Produces:
  - `EntryCategory` (`GovAccount`, `PinToken`, `ApiKey`, `SecureNote`)
  - `EntryPayload` (struct chứa `title`, `favorite`, `tags`, `expires_at`, `notes`, và enum `EntryData` cho 4 biểu mẫu)
  - `VaultEntry { id, category, payload, created_at, updated_at, deleted_at }`
  - `VaultDb` với các phương thức:
    - `create_new(path: &Path, password: &str, keyfile: Option<&[u8]>) -> Result<(Self, SecretKey), VaultError>`
    - `open_and_unlock(path: &Path, password: &str, keyfile: Option<&[u8]>) -> Result<(Self, SecretKey), VaultError>`
    - `change_master_password(&self, dek: &SecretKey, new_password: &str, new_keyfile: Option<&[u8]>) -> Result<(), VaultError>`
    - `upsert_entry(&self, dek: &SecretKey, entry: &VaultEntry) -> Result<(), VaultError>`
    - `list_entries(&self, dek: &SecretKey, include_deleted: bool) -> Result<Vec<VaultEntry>, VaultError>`
    - `soft_delete_entry(&self, id: &str) -> Result<(), VaultError>`
    - `restore_entry(&self, id: &str) -> Result<(), VaultError>`
    - `purge_entry(&self, id: &str) -> Result<(), VaultError>`
    - `record_audit(&self, event_type: &str, entry_id: Option<&str>, detail: &str) -> Result<(), VaultError>`
    - `list_audit_events(&self, limit: usize) -> Result<Vec<AuditEvent>, VaultError>`

- [ ] **Step 1: Viết integration tests trong `src-tauri/src/storage/db.rs`**
  Gồm các test trên file tạm (`tempfile` hoặc `std::env::temp_dir`):
  - `test_create_unlock_wrong_password_and_keyfile` *(Review Focus #1)*: sai password hoặc thiếu keyfile trả `VaultError::InvalidCredentials` và ghi dòng `unlock_fail` vào `audit_events`.
  - `test_crud_4_categories_and_no_plaintext_on_disk`: lưu đủ 4 loại bản ghi, đọc raw bytes của file `.ictcvault` xác nhận không chứa chuỗi mật khẩu/PIN/API key ở dạng bản rõ.
  - `test_change_master_password_re_wraps_dek_only`: đổi Master Password thành công, mật khẩu cũ bị từ chối, mật khẩu mới giải mã được toàn bộ bản ghi cũ.
  - `test_row_swap_tampering_detected` *(Review Focus #2)*: dùng SQL tráo `ciphertext` giữa 2 bản ghi → `list_entries` phát hiện lỗi AAD mismatch.
- [ ] **Step 2: Chạy test xác nhận fail**
  Run: `cargo test --manifest-path src-tauri/Cargo.toml storage::db`
  Expected: FAIL.
- [ ] **Step 3: Cài đặt `models/entry.rs` và `storage/db.rs`**
  Khởi tạo bảng `vault_meta`, `entries`, `attachments`, `audit_events` với `PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON;`. Dùng `AAD = format!("entry:{}:v1", entry.id)` khi mã hóa từng dòng.
- [ ] **Step 4: Chạy test xác nhận PASS**
  Run: `cargo test --manifest-path src-tauri/Cargo.toml storage::db`
  Expected: PASS.
- [ ] **Step 5: Commit**
  `git add src-tauri/src/models src-tauri/src/storage && git commit -m "feat(storage): implement encrypted SQLite .ictcvault storage with audit logging"`

---

### Task 4: Tệp đính kèm mã hóa, TOTP 2FA & Đánh giá sức khỏe mật khẩu

**Files:**
- Create: `src-tauri/src/storage/attachments.rs`
- Create: `src-tauri/src/security/mod.rs`
- Create: `src-tauri/src/security/totp.rs`
- Create: `src-tauri/src/models/health.rs`

**Interfaces:**
- Consumes: `storage::db::VaultDb`, `crypto::{SecretKey, encrypt_aead, decrypt_aead, calculate_entropy_bits}`, `models::entry::VaultEntry`
- Produces:
  - `add_attachment(db, dek, entry_id, filename, mime, bytes) -> Result<AttachmentMeta, VaultError>`
  - `get_attachment_bytes(db, dek, attachment_id) -> Result<(String, Vec<u8>), VaultError>`
  - `delete_attachment(db, attachment_id) -> Result<(), VaultError>`
  - `generate_totp_code(secret_base32: &str, timestamp: u64) -> Result<TotpCode { code: String, remaining_secs: u64, period: u64 }, VaultError>`
  - `evaluate_vault_health(entries: &[VaultEntry], now_ts: i64) -> VaultHealthReport` (tính điểm 0–100, mật khẩu yếu, mật khẩu trùng lặp, bản ghi sắp hết hạn ≤ 30 ngày / đã quá hạn).

- [ ] **Step 1: Viết unit test cho attachments, TOTP và health report**
  - `test_attachment_encrypt_decrypt_and_reject_over_10mb` *(Review Focus #4)*: file 10 MiB + 1 byte trả `VaultError::AttachmentTooLarge`; file hợp lệ giải mã đúng byte gốc & khớp SHA-256.
  - `test_totp_rfc6238_known_vector`: kiểm tra vector chuẩn RFC 6238 trả đúng mã 6 chữ số và `remaining_secs` trong `1..=30`.
  - `test_health_report_detects_weak_reused_and_expiring`: 2 tài khoản dùng chung mật khẩu yếu + 1 chứng thư số sắp hết hạn trong 10 ngày → điểm giảm đúng và liệt kê đủ 3 cảnh báo.
- [ ] **Step 2: Chạy test xác nhận fail**
  Run: `cargo test --manifest-path src-tauri/Cargo.toml "attachments|totp|health"`
  Expected: FAIL.
- [ ] **Step 3: Cài đặt `attachments.rs`, `totp.rs`, `health.rs`**
- [ ] **Step 4: Chạy test xác nhận PASS**
  Run: `cargo test --manifest-path src-tauri/Cargo.toml "attachments|totp|health"`
  Expected: PASS.
- [ ] **Step 5: Commit**
  `git add src-tauri/src/storage/attachments.rs src-tauri/src/security src-tauri/src/models/health.rs && git commit -m "feat(security): add encrypted attachments, TOTP 2FA, and vault health analyzer"`

---

### Task 5: Sao lưu nguyên tử (`.ictcvault` + SHA-256) & Nhập CSV (Chrome/Edge/KeePass)

**Files:**
- Create: `src-tauri/src/storage/backup.rs`

**Interfaces:**
- Consumes: `storage::db::VaultDb`, `crypto::SecretKey`, `models::entry::{VaultEntry, EntryCategory, EntryPayload, EntryData}`
- Produces:
  - `create_verified_backup(db: &VaultDb, dest_path: &Path) -> Result<BackupResult { path: String, sha256: String, size_bytes: u64 }, VaultError>`
  - `import_browser_csv(db: &VaultDb, dek: &SecretKey, csv_bytes: &[u8]) -> Result<ImportSummary { imported: usize, skipped: usize, errors: Vec<String> }, VaultError>`

- [ ] **Step 1: Viết test cho backup & CSV import**
  - `test_backup_creates_valid_copy_and_sha256`: backup ra đường dẫn mới, mở khóa được bản backup bằng cùng Master Password và SHA-256 khớp file thực tế.
  - `test_import_csv_utf8_bom_and_malformed_rows` *(Review Focus #4)*: nhập CSV chuẩn Chrome/Edge có UTF-8 BOM, tên hệ thống tiếng Việt có dấu, dấu phẩy trong ngoặc kép, kèm 1 dòng lỗi → nhập thành công các dòng hợp lệ, báo `skipped: 1` mà không crash.
- [ ] **Step 2: Chạy test xác nhận fail**
  Run: `cargo test --manifest-path src-tauri/Cargo.toml storage::backup`
  Expected: FAIL.
- [ ] **Step 3: Cài đặt `backup.rs`**
  Sử dụng SQLite Online Backup API (`rusqlite::backup::Backup`) để sao lưu an toàn ngay cả khi đang ở chế độ WAL, sau đó tính SHA-256.
- [ ] **Step 4: Chạy test xác nhận PASS**
  Run: `cargo test --manifest-path src-tauri/Cargo.toml storage::backup`
  Expected: PASS.
- [ ] **Step 5: Commit**
  `git add src-tauri/src/storage/backup.rs && git commit -m "feat(backup): add atomic SQLite backup with SHA-256 and browser CSV importer"`

---

### Task 6: Bảo mật tầng Windows (Anti-Screen-Capture & Clipboard Protection) + Tauri IPC Commands

**Files:**
- Create: `src-tauri/src/security/clipboard.rs`
- Create: `src-tauri/src/security/win_hardening.rs`
- Create: `src-tauri/src/commands/mod.rs`
- Create: `src-tauri/src/commands/vault_cmd.rs`
- Create: `src-tauri/src/commands/entry_cmd.rs`
- Create: `src-tauri/src/commands/attachment_cmd.rs`
- Create: `src-tauri/src/commands/health_cmd.rs`
- Create: `src-tauri/src/commands/system_cmd.rs`
- Modify: `src-tauri/src/lib.rs`

**Interfaces:**
- Consumes: toàn bộ `crypto`, `storage`, `security`, `models`
- Produces:
  - `AppState` (chứa `Mutex<Option<UnlockedSession { db, dek, vault_path, last_activity }>>`)
  - Tauri IPC commands đăng ký trong `tauri::generate_handler![...]`:
    - `vault_status`, `create_vault`, `unlock_vault`, `lock_vault`, `change_master_password`
    - `list_entries`, `upsert_entry`, `soft_delete_entry`, `restore_entry`, `purge_entry`, `generate_password`, `generate_totp`
    - `add_attachment`, `get_attachment`, `delete_attachment`
    - `get_health_report`, `get_audit_logs`
    - `copy_secret_with_autoclear`, `set_screen_capture_guard`, `create_backup`, `import_csv`

- [ ] **Step 1: Viết unit test cho clipboard hash guard & session lock state**
  - `test_clipboard_should_clear_only_when_hash_matches` *(Review Focus #3)*: hàm `should_clear_clipboard(expected_sha256, current_text)` trả `true` khi khớp, `false` khi người dùng đã copy nội dung khác.
  - `test_locked_state_rejects_operations` *(Review Focus #5)*: sau khi gọi `lock()`, `AppState` không còn `DEK` và hàm kiểm tra phiên trả `VaultError::VaultLocked`.
- [ ] **Step 2: Chạy test xác nhận fail**
  Run: `cargo test --manifest-path src-tauri/Cargo.toml "clipboard|vault_cmd"`
  Expected: FAIL.
- [ ] **Step 3: Cài đặt `clipboard.rs`, `win_hardening.rs` và toàn bộ `commands/*`**
  Trên Windows (`#[cfg(target_os = "windows")]`):
  - `set_screen_capture_guard(hwnd, enabled)` gọi `SetWindowDisplayAffinity(hwnd, WDA_EXCLUDEFROMCAPTURE)` khi `enabled == true` và `WDA_NONE` khi `false`.
  - `copy_secret_protected` ghi văn bản vào Win32 Clipboard kèm 2 format `ExcludeClipboardContentFromMonitorProcessing` và `CanIncludeInClipboardHistory` (DWORD = 0), rồi spawn task chờ `clear_after_secs` kiểm tra hash trước khi xóa.
- [ ] **Step 4: Chạy toàn bộ Rust test suite**
  Run: `cargo test --manifest-path src-tauri/Cargo.toml`
  Expected: PASS toàn bộ.
- [ ] **Step 5: Commit**
  `git add src-tauri/src && git commit -m "feat(ipc): add Windows hardening, protected clipboard, and Tauri IPC commands"`

---

### Task 7: Nền tảng Frontend (Types, IPC Client, Tìm kiếm tiếng Việt không dấu, Store & LockScreen)

**Files:**
- Create: `src/types/vault.ts`
- Create: `src/lib/tauriApi.ts`
- Create: `src/lib/vietnameseSearch.ts`
- Create: `src/lib/vietnameseSearch.test.ts`
- Create: `src/store/useVaultStore.ts`
- Create: `src/store/useVaultStore.test.ts`
- Create: `src/components/LockScreen.tsx`

**Interfaces:**
- Consumes: Tauri IPC commands từ Task 6
- Produces:
  - `normalizeVietnamese(text: string): string` & `matchesEntryQuery(entry: VaultEntry, query: string): boolean`
  - `useVaultStore` hook quản lý trạng thái khóa/mở, danh sách bản ghi, bộ lọc, bộ đếm ngược auto-lock (5 phút idle), hàm `lockVault()` xóa sạch toàn bộ state bí mật trong JS memory.
  - `LockScreen` hỗ trợ: tạo két sắt mới (chọn đường dẫn `.ictcvault`, kiểm tra độ mạnh Master Password, tùy chọn tạo Keyfile), mở két sắt có sẵn (chọn file `.ictcvault` + Keyfile nếu bật).

- [ ] **Step 1: Viết Vitest unit test cho `vietnameseSearch.ts` và `useVaultStore.ts`**
  - `vietnameseSearch.test.ts`: tìm `"cong dich vu cong"` khớp `"Cổng Dịch vụ công Quốc gia"`; tìm `"chu ky so"` khớp `"Chữ ký số VNPT-CA"`.
  - `useVaultStore.test.ts` *(Review Focus #5)*: gọi `lockVault()` phải reset `entries = []`, `selectedEntryId = null`, `isUnlocked = false`.
- [ ] **Step 2: Chạy Vitest xác nhận fail**
  Run: `npx vitest run`
  Expected: FAIL.
- [ ] **Step 3: Cài đặt `types/vault.ts`, `tauriApi.ts`, `vietnameseSearch.ts`, `useVaultStore.ts`, `LockScreen.tsx`**
- [ ] **Step 4: Chạy Vitest và TypeScript typecheck**
  Run: `npx vitest run && npx tsc --noEmit`
  Expected: PASS không có lỗi kiểu.
- [ ] **Step 5: Commit**
  `git add src && git commit -m "feat(ui): add typed IPC client, Vietnamese search, vault store, and lock screen"`

---

### Task 8: Giao diện chính 3 cột — Sidebar, EntryList, EntryDetail & 4 Biểu mẫu chuyên biệt

**Files:**
- Create: `src/components/Sidebar.tsx`
- Create: `src/components/EntryList.tsx`
- Create: `src/components/EntryDetail.tsx`
- Create: `src/components/EntryFormModal.tsx`
- Modify: `src/App.tsx`

**Interfaces:**
- Consumes: `useVaultStore`, `tauriApi`, `matchesEntryQuery`
- Produces: Không gian làm việc 3 cột hoàn chỉnh cho 4 nhóm nghiệp vụ ICTC (`Tài khoản công vụ`, `Mã PIN & Chứng thư số`, `Khóa API & Secret`, `Ghi chú mật`), phím tắt `Ctrl+K` (tìm kiếm) và `Ctrl+L` (khóa két ngay), copy nhanh có thanh đếm ngược 20s, hiển thị mã TOTP 6 số realtime, đính kèm/tải xuống tệp mã hóa.

- [ ] **Step 1: Cài đặt `Sidebar.tsx` và `EntryList.tsx`**
  Hỗ trợ lọc theo 4 danh mục, Yêu thích, Sắp hết hạn, Thùng rác; phím tắt toàn cục `Ctrl+K` focus ô tìm kiếm, `Ctrl+L` khóa két ngay lập tức.
- [ ] **Step 2: Cài đặt `EntryDetail.tsx` và `EntryFormModal.tsx`**
  - `EntryDetail`: che mặc định mọi trường nhạy cảm (mật khẩu, PIN, PUK, Secret Key), bấm hiện/ẩn, nút Copy gọi `copy_secret_with_autoclear` và hiện toast đếm ngược 20s; tự động gọi `generate_totp` mỗi giây khi bản ghi có TOTP secret; quản lý tệp đính kèm.
  - `EntryFormModal`: chuyển đổi động các trường theo 4 template, tích hợp nút sinh mật khẩu mạnh / PIN / API token từ Rust CSPRNG.
- [ ] **Step 3: Kết nối vào `src/App.tsx` kèm listener hoạt động người dùng cho Auto-Lock**
- [ ] **Step 4: Kiểm tra typecheck & build frontend**
  Run: `npx tsc --noEmit && npm run build`
  Expected: Build thành công không lỗi.
- [ ] **Step 5: Commit**
  `git add src && git commit -m "feat(ui): build 3-pane vault workspace, 4 ICTC templates, TOTP display, and attachments"`

---

### Task 9: Dashboard Sức khỏe Bảo mật, Nhật ký cục bộ, Cài đặt & Đóng gói Windows (MSI + Portable)

**Files:**
- Create: `src/components/HealthDashboard.tsx`
- Create: `src/components/AuditLogView.tsx`
- Create: `src/components/SettingsModal.tsx`
- Modify: `src/App.tsx`
- Modify: `src-tauri/tauri.conf.json` (cấu hình bundle NSIS/MSI và icon)

**Interfaces:**
- Consumes: `get_health_report`, `get_audit_logs`, `change_master_password`, `set_screen_capture_guard`, `create_backup`, `import_csv`
- Produces: Màn hình hoàn chỉnh cho kiểm toán mật khẩu, xem nhật ký, cấu hình bảo mật Windows, sao lưu 1 chạm và nhập CSV từ trình duyệt; bản build release Windows (`.exe` portable & installer).

- [ ] **Step 1: Cài đặt `HealthDashboard.tsx`, `AuditLogView.tsx`, `SettingsModal.tsx`**
  - `HealthDashboard`: vòng điểm 0–100, thẻ phân loại mật khẩu yếu / trùng lặp / sắp hết hạn, bấm vào mục nào nhảy thẳng tới bản ghi đó để cập nhật.
  - `AuditLogView`: bảng nhật ký bảo mật cục bộ theo thời gian (mở khóa, thất bại, sao chép, sao lưu).
  - `SettingsModal`: bật/tắt chống chụp màn hình Windows, chỉnh thời gian Auto-Lock và Auto-Clear Clipboard, đổi Master Password, sao lưu 1 chạm (hiển thị mã SHA-256), nhập CSV từ Chrome/Edge/KeePass (kèm cảnh báo nhắc xóa file CSV gốc).
- [ ] **Step 2: Chạy toàn bộ bộ kiểm thử (Rust + Frontend)**
  Run: `cargo test --manifest-path src-tauri/Cargo.toml && npx vitest run && npx tsc --noEmit`
  Expected: 100% PASS.
- [ ] **Step 3: Kiểm tra biên dịch ứng dụng Tauri release trên Windows**
  Run: `npm run tauri build`
  Expected: Sinh thành công file thực thi `src-tauri/target/release/ictc-vault.exe` (chạy portable) và bộ cài đặt trong `src-tauri/target/release/bundle/`.
- [ ] **Step 4: Commit**
  `git add . && git commit -m "feat: add health dashboard, audit log, settings, and Windows release packaging"`
