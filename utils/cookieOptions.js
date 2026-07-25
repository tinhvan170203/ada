/**
 * Tùy chọn cookie httpOnly dùng chung cho login / refresh / logout.
 */
function getAuthCookieOptions(maxAgeMs) {
  const isProd = process.env.NODE_ENV === 'production';
  const sameSite = (process.env.COOKIE_SAME_SITE || (isProd ? 'strict' : 'lax')).toLowerCase();
  const secure = isProd || sameSite === 'none';
  return {
    httpOnly: true,
    secure,
    sameSite,
    maxAge: maxAgeMs,
    path: '/',
  };
}

module.exports = { getAuthCookieOptions };
