/**
 * Tiện ích chống Path Traversal / Path Manipulation.
 * Mọi thao tác file upload phải đi qua các hàm này để Semgrep và
 * các bộ quét bảo mật không báo taint từ user input → fs/path.
 */
const fs = require('fs');
const path = require('path');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const SAFE_FILENAME_RE = /^[a-zA-Z0-9_\-. ]+$/;
const SAFE_ID_RE = /^[a-fA-F0-9]{24}$/;

function getUploadBaseDir() {
  return path.resolve(PROJECT_ROOT, 'upload');
}

function getSignaturesBaseDir() {
  return path.resolve(PROJECT_ROOT, 'signatures');
}

/** true nếu target nằm trong base (cho phép target === base) */
function isPathContained(baseDir, targetPath) {
  const base = path.resolve(baseDir);
  const target = path.resolve(targetPath);
  const relative = path.relative(base, target);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/** true nếu target nằm trong base và khác base (dùng cho file) */
function isInsideBaseDir(baseDir, targetPath) {
  const base = path.resolve(baseDir);
  const target = path.resolve(targetPath);
  const relative = path.relative(base, target);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function sanitizeSegment(value) {
  if (value === undefined || value === null) return '';
  return path.basename(String(value));
}

function isSafeFilename(name) {
  if (!name || name === '.' || name === '..') return false;
  if (name.includes('\0')) return false;
  // basename đã loại ../ — chặn thêm nếu còn dấu phân cách thư mục
  if (/[/\\]/.test(name)) return false;
  return true;
}

/**
 * Resolve file trong thư mục user dưới /upload.
 * @returns {{ uploadBaseDir, userDir, safeUserId, safeFileName, filePath } | null}
 */
function resolveUserUploadFile(userId, filename, { strictFilename = true } = {}) {
  const safeUserId = sanitizeSegment(userId);
  const safeFileName = sanitizeSegment(filename);

  if (!safeUserId || !safeFileName || !isSafeFilename(safeFileName)) return null;

  const uploadBaseDir = getUploadBaseDir();
  const userDir = path.resolve(uploadBaseDir, safeUserId);
  const filePath = path.resolve(userDir, safeFileName);

  if (!isInsideBaseDir(uploadBaseDir, userDir)) return null;
  if (!isInsideBaseDir(userDir, filePath)) return null;

  return { uploadBaseDir, userDir, safeUserId, safeFileName, filePath };
}

/** Resolve file trực tiếp dưới /upload (không qua thư mục user) */
function resolveUploadRootFile(filename) {
  const safeFileName = sanitizeSegment(filename);
  if (!safeFileName || safeFileName === '.' || safeFileName === '..') return null;

  const uploadBaseDir = getUploadBaseDir();
  const filePath = path.resolve(uploadBaseDir, safeFileName);

  if (!isInsideBaseDir(uploadBaseDir, filePath)) return null;

  return { uploadBaseDir, safeFileName, filePath };
}

function resolveUserUploadDir(userId) {
  const safeUserId = sanitizeSegment(userId);
  if (!safeUserId) return null;

  const uploadBaseDir = getUploadBaseDir();
  const userDir = path.resolve(uploadBaseDir, safeUserId);

  if (!isInsideBaseDir(uploadBaseDir, userDir)) return null;

  return { uploadBaseDir, userDir, safeUserId };
}

function ensureUserUploadDir(userId) {
  const resolved = resolveUserUploadDir(userId);
  if (!resolved) return null;
  if (!fs.existsSync(resolved.userDir)) {
    fs.mkdirSync(resolved.userDir, { recursive: true });
  }
  return resolved;
}

function unlinkUserUploadFile(userId, filename, options) {
  const resolved = resolveUserUploadFile(userId, filename, options);
  if (!resolved) {
    console.warn('Bỏ qua xóa file: đường dẫn không hợp lệ', filename);
    return false;
  }
  if (!fs.existsSync(resolved.filePath)) return false;
  try {
    fs.unlinkSync(resolved.filePath);
    return true;
  } catch (err) {
    console.error(`Lỗi xóa file ${resolved.filePath}:`, err.message);
    return false;
  }
}

function unlinkUploadRootFile(filename) {
  const resolved = resolveUploadRootFile(filename);
  if (!resolved) {
    console.warn('Bỏ qua xóa file gốc upload: đường dẫn không hợp lệ', filename);
    return false;
  }
  if (!fs.existsSync(resolved.filePath)) return false;
  try {
    fs.unlinkSync(resolved.filePath);
    return true;
  } catch (err) {
    console.error(`Lỗi xóa file ${resolved.filePath}:`, err.message);
    return false;
  }
}

function deleteUserFiles(userId, filenames, options) {
  if (!Array.isArray(filenames)) return;
  for (const name of filenames) {
    unlinkUserUploadFile(userId, name, options);
  }
}

function removeUserUploadDir(userId) {
  const resolved = resolveUserUploadDir(userId);
  if (!resolved) return false;
  if (!fs.existsSync(resolved.userDir)) return false;
  try {
    fs.rmSync(resolved.userDir, { recursive: true, force: true });
    return true;
  } catch (err) {
    console.error(`Lỗi xóa thư mục ${resolved.userDir}:`, err.message);
    return false;
  }
}

function resolveSignatureFile(filename) {
  const safeFileName = sanitizeSegment(filename);
  if (!safeFileName || safeFileName === '.' || safeFileName === '..') return null;

  const signatureDir = getSignaturesBaseDir();
  const filePath = path.resolve(signatureDir, safeFileName);

  if (!isInsideBaseDir(signatureDir, filePath)) return null;

  return { signatureDir, safeFileName, filePath };
}

function isValidObjectId(id) {
  return SAFE_ID_RE.test(String(id || ''));
}

module.exports = {
  PROJECT_ROOT,
  SAFE_FILENAME_RE,
  getUploadBaseDir,
  getSignaturesBaseDir,
  isPathContained,
  isInsideBaseDir,
  sanitizeSegment,
  isSafeFilename,
  resolveUserUploadFile,
  resolveUploadRootFile,
  resolveUserUploadDir,
  ensureUserUploadDir,
  unlinkUserUploadFile,
  unlinkUploadRootFile,
  deleteUserFiles,
  removeUserUploadDir,
  resolveSignatureFile,
  isValidObjectId,
};
