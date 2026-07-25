const jwt = require("jsonwebtoken");

/**
 * Lấy access token từ nhiều nguồn để hỗ trợ:
 * - API (header token / Authorization)
 * - iframe, <img>, window.open (query ?accessToken=)
 * - cookie httpOnly accessToken (sau khi login)
 */
function extractAccessToken(req) {
  const headerToken = req.headers.token || req.headers.authorization || "";
  if (typeof headerToken === "string" && headerToken.trim()) {
    const parts = headerToken.trim().split(/\s+/);
    if (parts.length >= 2 && /^Bearer$/i.test(parts[0])) {
      return parts[1];
    }
    // Tương thích client cũ: "token: Bearer xxx" hoặc chỉ gửi raw jwt
    if (parts.length === 1 && parts[0].split(".").length === 3) {
      return parts[0];
    }
    if (parts.length >= 2) {
      return parts[1];
    }
  }

  if (req.query && (req.query.accessToken || req.query.token)) {
    return String(req.query.accessToken || req.query.token);
  }

  if (req.cookies && req.cookies.accessToken) {
    return String(req.cookies.accessToken);
  }

  return null;
}

function verifyAccessToken(accessToken) {
  return new Promise((resolve, reject) => {
    jwt.verify(accessToken, process.env.ACCESS_TOKEN, (err, user) => {
      if (err) return reject(err);
      resolve(user);
    });
  });
}

const middlewareController = {
  /** Xác thực bắt buộc — dùng cho API JSON */
  verifyToken: async (req, res, next) => {
    try {
      const accessToken = extractAccessToken(req);
      if (!accessToken) {
        return res.status(401).json({ message: "You are not authenticated" });
      }
      const user = await verifyAccessToken(accessToken);
      req.userId = user;
      return next();
    } catch (err) {
      console.log(err.message);
      return res.status(403).json({ message: "Token đã hết hạn, vui lòng đăng nhập lại" });
    }
  },

  /**
   * Giống verifyToken nhưng ưu tiên dùng cho phục vụ file (preview/static).
   * Alias rõ ràng để gọi tại route file.
   */
  verifyTokenForFiles: async (req, res, next) => {
    return middlewareController.verifyToken(req, res, next);
  },
};

module.exports = middlewareController;
module.exports.extractAccessToken = extractAccessToken;
