pub mod attachments;
pub mod db;

pub use attachments::{
    add_attachment, delete_attachment, get_attachment_bytes, list_attachments, AttachmentMeta,
    MAX_ATTACHMENT_BYTES,
};
pub use db::VaultDb;
