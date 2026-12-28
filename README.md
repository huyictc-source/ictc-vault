# ICTC Vault — Két sắt Mật khẩu & Khóa Bảo mật (Offline-first)

**ICTC Vault** là ứng dụng desktop mã nguồn mở, **100% Offline-first**, được xây dựng bằng **Tauri v2 + Rust + React 19 + TypeScript + Tailwind CSS v4 + SQLite** nhằm lưu trữ mã hóa cục bộ toàn bộ mật khẩu tài khoản công vụ, mã PIN/chứng thư số, khóa API và ghi chú mật — cách ly hoàn toàn khỏi trình duyệt để phòng tránh rủi ro lộ lọt thông tin.

## Tính năng bảo mật cốt lõi

- **Cô lập mật mã trong Rust:** Toàn bộ khóa (`KEK`, `DEK`) chỉ tồn tại trong bộ nhớ Rust, không bao giờ đi qua IPC sang WebView và được xóa trắng RAM (`zeroize`) ngay khi khóa két.
- **Mã hóa phong bì (Envelope Encryption):**
  - Dẫn xuất khóa bằng **Argon2id** (`64 MiB`, `t = 3`, `p = 4`, salt 32 byte từ `OsRng`) kết hợp tùy chọn **Keyfile 2FA** (`SHA-256` mixing).
  - Mã hóa từng bản ghi & tệp đính kèm bằng **AES-256-GCM** kèm AAD chống tráo đổi/sửa đổi dữ liệu.
- **Lưu trữ 1 tệp `.ictcvault` (SQLite WAL + `secure_delete = ON`):** Ghi giao dịch ACID chống hỏng file khi mất điện đột ngột, dễ dàng sao lưu 1 chạm kèm mã kiểm tra **SHA-256**.
- **Bảo vệ tầng hệ điều hành Windows:**
  - Chống chụp/chia sẻ màn hình mặc định (`WDA_EXCLUDEFROMCAPTURE`).
  - Bảo vệ Clipboard Win32 (`ExcludeClipboardContentFromMonitorProcessing`, `CanIncludeInClipboardHistory = 0`, `CanUploadToCloudClipboard = 0`), tự xóa theo mã băm SHA-256 sau 20 giây và xóa ngay khi khóa két.
  - Zero-Network CSP chặn mọi kết nối mạng ngoài từ giao diện.
- **Cập nhật an toàn có chữ ký số Ed25519:** Chế độ kiểm tra cập nhật **thủ công** trong *Cài đặt → Cập nhật* (không kết nối mạng ngầm), xác thực chữ ký số gói phát hành từ GitHub Releases trước khi cài đặt.

## 4 Biểu mẫu chuyên biệt cho môi trường ICTC

1. **Tài khoản công vụ:** Hệ thống (Cổng DVC, SSO, Email công vụ, VPN, Nội bộ), URL, tên đăng nhập, mật khẩu + bộ sinh mật khẩu CSPRNG, **mã TOTP 2FA realtime**, ngày hết hạn.
2. **Mã PIN & Chứng thư số:** USB Token, chữ ký số (VNPT-CA, Viettel-CA, Ban Cơ yếu...), mã PIN, mã PUK, số Serial, hạn chứng thư.
3. **Khóa API & Secret:** Dịch vụ/Dự án, môi trường (`Production`/`Staging`/`Dev`), Endpoint, API Key, Secret Key, Scopes, lịch xoay vòng khóa.
4. **Ghi chú mật & Tệp đính kèm mã hóa:** Ghi chú Markdown + đính kèm tệp mã hóa ≤ 10 MiB (`.env`, `.pem`, `.pfx`, tài liệu mật).

## Phát triển & Đóng gói

### Yêu cầu môi trường
- Rust (stable) + Cargo
- Node.js 20+ & npm

### Lệnh thường dùng
```powershell
# Cài đặt thư viện
npm install

# Chạy chế độ phát triển
npm run tauri dev

# Chạy toàn bộ kiểm thử (Rust + Frontend)
cargo test --manifest-path src-tauri/Cargo.toml
npx vitest run
npx tsc --noEmit

# Đóng gói bản cài đặt Windows (.exe NSIS & .msi) + bản Portable (.exe)
npm run tauri build
```

### Phát hành phiên bản mới (Auto-Update)
1. Tăng `version` trong `package.json`, `src-tauri/Cargo.toml`, và `src-tauri/tauri.conf.json`.
2. Đẩy tag `git tag v0.2.0 && git push origin v0.2.0` — GitHub Actions (`.github/workflows/release.yml`) sẽ tự động build bản cài đặt Windows đã ký số Ed25519 và tạo `latest.json` trên GitHub Releases.
