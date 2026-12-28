# Thiết kế hệ thống: ICTC Vault (Két sắt mật khẩu & Khóa bảo mật Offline-first)

- **Ngày tạo:** 2026-12-28
- **Trạng thái:** Đề xuất (Chờ phê duyệt)
- **Phạm vi:** Dự án ứng dụng Desktop mới hoàn toàn tại `d:\Du_an\ICTC Vault`

---

## 1. Mục tiêu & Bài toán (Intent & Why)

Cán bộ kỹ thuật và công chức làm việc trên nhiều hệ thống công vụ (Cổng DVC, Email công vụ, SSO, VPN, chữ ký số/USB Token, hệ thống API nội bộ) thường có thói quen lưu mật khẩu trên trình duyệt (Chrome/Edge) hoặc ghi chép rời rạc trong file Excel/Notepad. Điều này tạo ra rủi ro lộ lọt nghiêm trọng khi máy tính bị nhiễm mã độc đánh cắp profile trình duyệt, đồng bộ đám mây ngoài kiểm soát, hoặc khi chia sẻ màn hình họp trực tuyến.

**ICTC Vault** là ứng dụng két sắt bảo mật **100% Offline-first** chạy độc lập trên máy tính Windows (và có thể biên dịch chéo macOS/Linux), lưu trữ mã hóa cục bộ toàn bộ:
1. **Tài khoản công vụ** (kèm mã xác thực 2 lớp TOTP tích hợp).
2. **Mã PIN & Chứng thư số** (USB Token, chữ ký số, mã PUK, hạn chứng thư).
3. **Khóa API & Secret** (API Key, Secret Token, Endpoint, môi trường, lịch xoay vòng khóa).
4. **Ghi chú mật & Tệp đính kèm mã hóa** (`.env`, `.pem`, `.pfx`, tài liệu mật ≤ 10 MB).

---

## 2. Mục tiêu, Phi mục tiêu & Điều tuyệt đối tránh

### Mục tiêu (Goals)
- **Zero-Network / Offline-first:** Ứng dụng không kết nối Internet, không gửi telemetry, không phụ thuộc máy chủ đám mây.
- **Bảo mật tầng hệ điều hành Windows:** Chống chụp màn hình (`WDA_EXCLUDEFROMCAPTURE`), chặn lưu vào Windows Clipboard History (`Win+V`), tự xóa clipboard sau 20 giây, tự khóa két khi không thao tác hoặc khi khóa máy Windows.
- **Cô lập mật mã tuyệt đối:** Toàn bộ thao tác dẫn xuất khóa, mã hóa/giải mã, sinh mật khẩu và tính mã TOTP thực hiện trong **Rust**. Khóa giải mã (`KEK`, `DEK`) và Master Password không bao giờ đi qua tầng giao diện web (WebView) và được xóa trắng RAM (`zeroize`) ngay khi khóa két.
- **Tiện dụng cho môi trường công vụ:** Giao diện tiếng Việt chuẩn mực, tìm kiếm tức thì (`Ctrl+K`), bộ lọc theo 4 nhóm nghiệp vụ, bảng đánh giá sức khỏe mật khẩu & cảnh báo hết hạn chứng thư số/API key, hỗ trợ nhập dữ liệu từ Chrome/Edge CSV để di cư khỏi trình duyệt.
- **Dễ triển khai:** Có thể đóng gói cả bản cài đặt (`.msi`/`.exe`) lẫn bản **Portable** (chạy trực tiếp không cần quyền Administrator trên máy cơ quan).

### Phi mục tiêu (Non-goals — chưa làm ở phiên bản v1.0)
- Không xây dựng máy chủ đồng bộ đám mây (Cloud Sync) hay quản trị tập trung nhiều người dùng (RBAC server).
- Không xây dựng browser extension tự động điền mật khẩu (v1.0 ưu tiên cách ly hoàn toàn trình duyệt; dùng sao chép bảo vệ clipboard hoặc gõ tay).
- Không làm ứng dụng di động (iOS/Android) ở giai đoạn đầu.

### Điều tuyệt đối tránh (Anti-goals — thất bại dù chạy được)
- Lưu khóa mã hóa hoặc bản rõ bí mật trong `localStorage`, `IndexedDB`, file log, hoặc biến state kéo dài sau khi khóa két.
- Rò rỉ mật khẩu đã copy vào Windows Clipboard History (`Win+V`) hoặc Cloud Clipboard.
- Cho phép tạo request mạng ra ngoài từ WebView (vi phạm CSP).
- Làm hỏng file két sắt khi mất điện đột ngột (bắt buộc ghi giao dịch ACID qua SQLite).

---

## 3. Phân tích các phương án công nghệ (Approaches)

| Tiêu chí | Phương án A: Tauri v2 + Rust + React 19 (Đề xuất) | Phương án B: Electron + Node.js + React | Phương án C: Web App / PWA cục bộ (WebCrypto) |
| :--- | :--- | :--- | :--- |
| **An toàn bộ nhớ & Mật mã** | Rất cao — Rust quản lý trực tiếp RAM, hỗ trợ `zeroize`, tách biệt hoàn toàn với WebView | Trung bình — V8 GC giữ chuỗi plaintext lâu trong heap, khó xóa trắng RAM | Thấp — phụ thuộc trình duyệt, dễ bị extension/XSS truy cập |
| **Tích hợp bảo mật Windows** | Gọi trực tiếp Win32 API (`WDA_EXCLUDEFROMCAPTURE`, Clipboard flags, Session Lock) | Cần native addon C++ (node-gyp), phức tạp khi build | Không thể thực hiện |
| **Dung lượng & Hiệu năng** | ~8–15 MB, khởi động < 1 giây, tốn rất ít RAM | ~120–180 MB (đóng gói cả Chromium), tốn RAM | Nhẹ nhưng chạy trong trình duyệt |
| **Xu hướng hiện đại** | Xu hướng chủ đạo mới nhất (OneKeePass, IronVault, VaultForge) | Cũ dần, nặng nề | Trái với mục tiêu "tránh trình duyệt" |

**Quyết định:** Chọn **Phương án A (Tauri v2 + Rust + React 19 + TypeScript + Tailwind CSS v4 + SQLite `rusqlite`)**. Môi trường máy hiện tại đã cài sẵn `rustc 1.101.0`, `cargo 1.101.0`, `node v26.14.0`, `npm 11.21.3` nên sẵn sàng phát triển ngay.

---

## 4. Kiến trúc bảo mật & Mật mã (Security & Crypto Design)

### 4.1. Mô hình mã hóa phong bì (Envelope Encryption)
```text
Master Password (+ Keyfile tùy chọn qua SHA-256)
        │
        ▼  Argon2id (m=64 MiB, t=3, p=4, salt=32B)
   [ KEK - 256-bit ]
        │
        ▼  AES-256-GCM Unwrap (nonce=12B, AAD=VaultHeader)
   [ DEK - 256-bit ngẫu nhiên từ OsRng ]
        │
        ▼  AES-256-GCM (nonce=12B riêng từng dòng, AAD=entry_id|version)
   [ Bản ghi mã hóa trong SQLite (.ictcvault) ]
```
- **Lợi ích:** Khi người dùng đổi Master Password hoặc bật/tắt Keyfile, hệ thống chỉ cần bọc lại (re-wrap) `DEK` mới mà không phải giải mã và mã hóa lại toàn bộ cơ sở dữ liệu.
- **Xác thực toàn vẹn:** Mọi bản ghi và header đều dùng AEAD (`AES-256-GCM`) kèm AAD (Additional Authenticated Data) để chống sửa đổi hoặc tráo đổi bản ghi giữa các dòng.
- **Xóa trắng bộ nhớ:** Toàn bộ struct chứa `KEK`, `DEK`, `MasterPassword` dùng crate `zeroize` (`ZeroizeOnDrop`). Khi khóa két (`lock_vault`), `DEK` bị hủy ngay lập tức khỏi RAM.

### 4.2. Cấu trúc file két sắt (`.ictcvault`)
Mỗi két sắt là **một tệp SQLite duy nhất** (bật chế độ `WAL` + `PRAGMA foreign_keys = ON` + `PRAGMA secure_delete = ON` để ghi đè dữ liệu đã xóa ở cấp trang SQLite):
- `vault_meta`: lưu phiên bản định dạng (`ICTCV1`), tham số Argon2id, `salt`, `wrapped_dek`, `wrapped_dek_nonce`, `keyfile_required` (bool), `created_at`, `updated_at`.
- `entries`: `id` (UUID), `category` (`gov_account` | `pin_token` | `api_key` | `secure_note`), `ciphertext` (BLOB — mã hóa toàn bộ JSON chứa tiêu đề, tài khoản, mật khẩu, ghi chú, tags, ngày hết hạn), `nonce` (12B), `created_at`, `updated_at`, `deleted_at` (soft-delete vào Thùng rác 30 ngày).
- `attachments`: `id`, `entry_id`, `filename_enc`, `mime_enc`, `ciphertext`, `nonce`, `size_bytes`, `sha256_plain`.
- `audit_events`: `id`, `event_type` (`unlock_ok`, `unlock_fail`, `copy_secret`, `create_entry`, `update_entry`, `delete_entry`, `export_backup`, `change_password`), `entry_id`, `detail`, `created_at`.

### 4.3. Bảo vệ tầng hệ điều hành Windows
1. **Chống chụp màn hình:** Gọi Win32 `SetWindowDisplayAffinity(hwnd, WDA_EXCLUDEFROMCAPTURE)` khi khởi động (cho phép bật/tắt trong Cài đặt, mặc định **BẬT**).
2. **Bảo vệ Clipboard:** Khi copy mật khẩu/PIN/API key từ Rust, gắn định dạng Windows `ExcludeClipboardContentFromMonitorProcessing` và `CanIncludeInClipboardHistory` (= 0) để chặn `Win+V` và đồng bộ clipboard đám mây; đồng thời khởi chạy bộ đếm ngược (mặc định 20 giây) để tự xóa clipboard nếu nội dung vẫn khớp mã băm đã copy.
3. **Tự động khóa (Auto-Lock):** Khóa két khi không thao tác (mặc định 5 phút), khi thu nhỏ ứng dụng (tùy chọn), hoặc khi nhận sự kiện khóa màn hình Windows.
4. **Chống rò rỉ mạng (CSP):** Cấu hình Tauri `security.csp` chỉ cho phép `default-src 'self'`, cấm toàn bộ kết nối mạng ngoài.

---

## 5. Thiết kế nghiệp vụ & Giao diện (UX / Functional Design)

### 5.1. 4 Biểu mẫu chuyên biệt cho môi trường ICTC
1. **Tài khoản công vụ (`gov_account`):** Tên hệ thống, Phân loại (Cổng DVC / SSO / Email công vụ / VPN / Nội bộ), URL, Tên đăng nhập, Mật khẩu (kèm bộ sinh mật khẩu mạnh), Secret TOTP 2FA (hiển thị mã 6 số + vòng đếm ngược 30s), Ngày hết hạn mật khẩu, Ghi chú.
2. **Mã PIN & Chứng thư số (`pin_token`):** Tên thiết bị/chứng thư, Mã PIN, Mã PUK/Khôi phục, Số Serial, Nhà cung cấp (VNPT-CA, Viettel-CA, Ban Cơ yếu...), Ngày cấp & Ngày hết hạn, Ghi chú.
3. **Khóa API & Secret (`api_key`):** Tên dịch vụ/dự án, Môi trường (`Production` / `Staging` / `Dev`), Endpoint URL, API Key / Client ID, Secret Key / Token, Phạm vi quyền (Scopes), Ngày cần xoay vòng khóa, Ghi chú.
4. **Ghi chú mật (`secure_note`):** Tiêu đề, Nội dung Markdown, Danh sách tệp đính kèm mã hóa (≤ 10 MB/tệp).

### 5.2. Bố cục ứng dụng (3 cột tối giản, chuẩn Desktop)
- **Cột 1 — Thanh điều hướng (Sidebar):** Bộ lọc nhanh (Tất cả, Yêu thích, 4 nhóm nghiệp vụ, Sắp hết hạn, Sức khỏe mật khẩu, Nhật ký bảo mật, Thùng rác), nút khóa két nhanh (`Ctrl+L`), nút Cài đặt.
- **Cột 2 — Danh sách bản ghi:** Thanh tìm kiếm nhanh (`Ctrl+K`), sắp xếp theo tên/cập nhật/hạn dùng, nút `+ Thêm mới`.
- **Cột 3 — Chi tiết & Thao tác nhanh:** Xem/ẩn bí mật, nút Copy nhanh (hiển thị toast đếm ngược tự xóa clipboard 20s), mã TOTP chạy realtime, lịch sử sửa đổi, tệp đính kèm.

### 5.3. Bảng sức khỏe bảo mật & Di cư dữ liệu
- **Vault Health Dashboard:** Tính điểm an toàn (0–100), liệt kê mật khẩu yếu (entropy < 50 bit), mật khẩu dùng trùng giữa nhiều hệ thống, và danh sách mật khẩu/chứng thư số/API key sắp hết hạn (≤ 30 ngày) hoặc đã quá hạn.
- **Nhập/Xuất & Sao lưu:**
  - **Sao lưu 1 chạm:** Copy nguyên file `.ictcvault` (đã checkpoint WAL) kèm file `.sha256` để kiểm tra toàn vẹn.
  - **Nhập CSV từ Chrome/Edge/KeePass:** Đọc file CSV cục bộ, ánh xạ vào `gov_account`, và nhắc người dùng xóa file CSV bản rõ sau khi nhập xong.

---

## 6. Ràng buộc toàn cục (Global Constraints)

- **Nền tảng mục tiêu:** Windows 10/11 (x64) ưu tiên hàng đầu; lõi Rust thuần chuẩn chéo nền tảng để có thể build macOS/Linux.
- **Ngôn ngữ giao diện:** Tiếng Việt mặc định (UTF-8, hỗ trợ tìm kiếm không dấu tiếng Việt).
- **Mạng:** 0 kết nối mạng ngoài; CSP `default-src 'self'; connect-src 'self' ipc: http://ipc.localhost;`.
- **Tham số mật mã tối thiểu:** Argon2id `m_cost >= 65536` KiB, `t_cost >= 3`, `p_cost >= 4`; AES-256-GCM với nonce 96-bit sinh từ `OsRng`.
- **Giới hạn tệp đính kèm:** Tối đa `10_485_760` bytes (10 MiB) mỗi tệp.
- **Độ trễ mở khóa:** Thời gian KDF Argon2id mục tiêu trong khoảng 200ms – 600ms trên CPU văn phòng tiêu chuẩn.
