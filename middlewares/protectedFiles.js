const path = require('path');
const fs = require('fs');
const {
  getUploadBaseDir,
  getSignaturesBaseDir,
  isInsideBaseDir,
  sanitizeSegment,
  resolveUserUploadFile,
  resolveUploadRootFile,
  resolveSignatureFile,
} = require('../utils/pathSecurity');

const INLINE_SAFE_EXT = new Set([
  '.pdf', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.txt',
]);

function setNoStoreHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
}

/**
 * Phục vụ file upload đã đăng nhập.
 * - /upload/:id_user/:fileName  → thư mục theo user
 * - /upload/:fileName           → file gốc (thông báo đăng nhập…) — vẫn cần auth
 */
async function serveUpload(req, res) {
  try {
    setNoStoreHeaders(res);

    const idUser = req.params.id_user;
    const fileName = req.params.fileName;

    let resolved;
    if (idUser && fileName) {
      resolved = resolveUserUploadFile(idUser, fileName, { strictFilename: false });
      if (!resolved || !fs.existsSync(resolved.filePath)) {
        return res.status(404).json({ message: 'Không tìm thấy file' });
      }
      return res.sendFile(resolved.safeFileName, { root: resolved.userDir });
    }

    // Chỉ còn 1 segment: file ở thư mục upload gốc
    const rootName = fileName || idUser;
    // Không cho tải “tên thư mục user” (ObjectId) qua route 1 segment
    if (/^[a-fA-F0-9]{24}$/.test(String(rootName || ''))) {
      return res.status(403).json({ message: 'Truy cập bị từ chối' });
    }
    resolved = resolveUploadRootFile(rootName);
    if (!resolved || !fs.existsSync(resolved.filePath)) {
      return res.status(404).json({ message: 'Không tìm thấy file' });
    }

    // Không cho gửi thư mục / path lạ
    if (!isInsideBaseDir(getUploadBaseDir(), resolved.filePath)) {
      return res.status(403).json({ message: 'Truy cập không hợp lệ' });
    }

    return res.sendFile(resolved.safeFileName, { root: resolved.uploadBaseDir });
  } catch (error) {
    console.error('Lỗi serveUpload:', error.message);
    if (!res.headersSent) {
      return res.status(500).json({ message: 'Lỗi đọc file' });
    }
  }
}

async function serveSignature(req, res) {
  try {
    setNoStoreHeaders(res);
    const resolved = resolveSignatureFile(req.params.fileName);
    if (!resolved || !fs.existsSync(resolved.filePath)) {
      return res.status(404).json({ message: 'Không tìm thấy chữ ký/con dấu' });
    }
    return res.sendFile(resolved.safeFileName, { root: resolved.signatureDir });
  } catch (error) {
    console.error('Lỗi serveSignature:', error.message);
    if (!res.headersSent) {
      return res.status(500).json({ message: 'Lỗi đọc file chữ ký' });
    }
  }
}

/**
 * Chặn mọi request còn lại dưới /upload hoặc /signatures (path traversal, list dir…)
 */
function denyUploadListing(req, res) {
  setNoStoreHeaders(res);
  return res.status(403).json({ message: 'Truy cập bị từ chối' });
}

module.exports = {
  serveUpload,
  serveSignature,
  denyUploadListing,
  INLINE_SAFE_EXT,
};
