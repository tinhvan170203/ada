const express = require('express');
const app = express();
const cors = require('cors');
const mongoose = require('mongoose');
require('dotenv').config();
const cookies = require('cookie-parser');
const bodyParser = require('body-parser');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { isInsideBaseDir, getUploadBaseDir, sanitizeSegment } = require('./utils/pathSecurity');
const middlewareController = require('./middlewares/verifyToken');
const { serveUpload, serveSignature, denyUploadListing } = require('./middlewares/protectedFiles');

app.use(cookies());

// Security headers cơ bản (không cần thêm dependency)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-XSS-Protection', '0');
  res.removeHeader('X-Powered-By');
  next();
});

app.use((req, res, next) => {
  res.header(
    'Access-Control-Allow-Headers',
    'Origin, X-Requested-With, Content-Type, Accept, Authorization, token'
  );
  next();
});

function buildCorsOrigins() {
  const raw = process.env.CORS_ORIGINS || 'http://localhost:5173';
  const list = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return list.length > 0 ? list : ['http://localhost:5173'];
}

const corsOrigins = buildCorsOrigins();
app.use(
  cors({
    origin(origin, callback) {
      // Cho phép request không có Origin (curl, server-to-server, same-origin)
      if (!origin) return callback(null, true);
      if (corsOrigins.includes(origin)) return callback(null, true);
      return callback(null, false);
    },
    credentials: true,
  })
);

app.use(bodyParser.json({ limit: '50mb' }));
app.use(bodyParser.urlencoded({ extended: true, limit: '50mb' }));

const port = process.env.port || 5000;

const caicachhanhchinhRoute = require('./routes/caicachhanhchinh');
const authRoute = require('./routes/auth');
const caicachRoute = require('./routes/updatecaicach');

app.use('/auth', authRoute);
app.use('/cham-diem', caicachhanhchinhRoute);
app.use('/cchc', caicachRoute);

// --- File tài liệu / chữ ký: BẮT BUỘC đăng nhập (thay express.static công khai) ---
// Giữ nguyên URL /upload/... và /signatures/... để frontend không phải đổi path.
// iframe/<img> cross-origin: thêm ?accessToken=<jwt> (cookie SameSite=Lax không gửi cross-site).
app.get(
  '/upload/:id_user/:fileName',
  middlewareController.verifyTokenForFiles,
  serveUpload
);
app.get(
  '/upload/:fileName',
  middlewareController.verifyTokenForFiles,
  serveUpload
);
app.use('/upload', middlewareController.verifyTokenForFiles, denyUploadListing);

app.get(
  '/signatures/:fileName',
  middlewareController.verifyTokenForFiles,
  serveSignature
);
app.use('/signatures', middlewareController.verifyTokenForFiles, denyUploadListing);

function convertDocxToPdf(docxPath) {
  return new Promise((resolve, reject) => {
    const uploadBaseDir = getUploadBaseDir();
    const safeDocxPath = path.resolve(docxPath);
    const outputDir = path.dirname(safeDocxPath);

    if (!isInsideBaseDir(uploadBaseDir, safeDocxPath)) {
      return reject(new Error('Đường dẫn file không hợp lệ'));
    }

    if (!fs.existsSync(safeDocxPath)) {
      return reject(new Error('File không tồn tại'));
    }

    const libreOfficePath = 'C:\\Program Files\\LibreOffice\\program\\soffice.exe';
    const args = ['--headless', '--convert-to', 'pdf', safeDocxPath, '--outdir', outputDir];

    execFile(libreOfficePath, args, (error, stdout, stderr) => {
      if (error) {
        console.error('Convert PDF Error:', stderr || error.message);
        return reject(error);
      }

      const pdfPath = safeDocxPath.replace(/\.docx$/i, '.pdf');
      if (!fs.existsSync(pdfPath)) {
        return reject(new Error('Không tạo được file PDF'));
      }
      resolve(pdfPath);
    });
  });
}

app.get(
  '/preview/:id_user/:fileName',
  middlewareController.verifyTokenForFiles,
  async (req, res) => {
    try {
      const { id_user, fileName } = req.params;

      if (!mongoose.Types.ObjectId.isValid(id_user)) {
        return res.status(400).json({ message: 'id_user không hợp lệ' });
      }

      const safeUserId = sanitizeSegment(id_user);
      const safeFileName = sanitizeSegment(fileName);
      const ext = path.extname(safeFileName).toLowerCase();

      const uploadBaseDir = getUploadBaseDir();
      const userDir = path.resolve(uploadBaseDir, safeUserId);
      const filePath = path.resolve(userDir, safeFileName);

      if (!isInsideBaseDir(uploadBaseDir, filePath)) {
        return res.status(403).json({ message: 'Truy cập không hợp lệ' });
      }

      if (!fs.existsSync(filePath)) {
        return res.status(404).json({ message: 'Không tìm thấy file' });
      }

      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');

      if (ext === '.pdf') {
        res.setHeader(
          'Content-Disposition',
          `inline; filename="${encodeURIComponent(safeFileName)}"`
        );
        return res.sendFile(safeFileName, { root: userDir });
      }

      if (ext === '.docx') {
        const pdfFileName = safeFileName.replace(/\.docx$/i, '.pdf');
        const pdfPath = path.resolve(userDir, pdfFileName);

        let needConvert = false;
        if (!fs.existsSync(pdfPath)) {
          needConvert = true;
        } else {
          const docxTime = fs.statSync(filePath).mtimeMs;
          const pdfTime = fs.statSync(pdfPath).mtimeMs;
          if (docxTime > pdfTime) needConvert = true;
        }

        if (needConvert) {
          await convertDocxToPdf(filePath);
        }

        res.setHeader(
          'Content-Disposition',
          `inline; filename="${encodeURIComponent(pdfFileName)}"`
        );
        return res.sendFile(pdfFileName, { root: userDir });
      }

      return res.status(400).json({ message: 'Định dạng file không hỗ trợ preview' });
    } catch (error) {
      console.error('Lỗi preview file:', error);
      return res.status(500).json({ message: 'Lỗi preview file' });
    }
  }
);

require('./controllers/cronjob');

app.listen(Number(process.env.port) || 4000, () => {
  console.log('server running', Number(process.env.port) || port);
  console.log('CORS origins:', corsOrigins.join(', '));
});

mongoose.set('strictQuery', true);
mongoose.connect(
  process.env.URL_MONGODB,
  {
    useNewUrlParser: true,
    useUnifiedTopology: true,
  },
  (err) => {
    if (err) {
      console.log(err);
    } else {
      console.log('kết nối db thành công');
    }
  }
);
