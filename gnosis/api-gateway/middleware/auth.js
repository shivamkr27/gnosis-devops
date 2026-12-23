const jwt = require('jsonwebtoken');

const authenticateToken = (req, res, next) => {
  for(const key of ['x-user-id','x-username','x-gateway-secret','x-internal-service','x-internal-service-secret'])delete req.headers[key];
  const skipRoutes = [
    { path: '/', method: 'GET' },
    { path: '/auth/login', method: 'POST' },
    { path: '/auth/register', method: 'POST' },
    { path: '/auth/forgot-password-step1', method: 'POST' },
    { path: '/auth/forgot-password-step2', method: 'POST' },

    { path: '/content/reviews/approved', method: 'GET' },
    { path: '/health', method: 'GET' },
    { path: '/metrics', method: 'GET' }
  ];

  // Prefix-based skip for dynamic token paths
  const skipPrefixes = [
    { prefix: '/content/reviews/approve/', method: 'GET' },
    { prefix: '/content/reviews/reject/',  method: 'GET' },
  ];

  const shouldSkip =
    skipRoutes.some(r => req.path === r.path && req.method === r.method) ||
    skipPrefixes.some(r => req.method === r.method && req.path.startsWith(r.prefix));

  if (shouldSkip) {
    return next();
  }

  const authHeader = req.headers['authorization'];
  const token = /^Bearer ([^ ]+)$/i.exec(authHeader||'')?.[1]; // Bearer <token>

  if (!token) {
    console.log(`[Auth] Blocked: No token for ${req.method} ${req.path}`);
    return res.status(401).json({ error: "unauthorized" });
  }

  jwt.verify(token, require('../../common/identity').verify,require('../../common/identity').options,(err, decoded) => {
    if (err || !require('../../common/atomic').uuid(decoded?.userId) || !decoded?.username) {
      console.log(`[Auth] Blocked: Invalid token for ${req.method} ${req.path}`);
      return res.status(401).json({ error: "unauthorized" });
    }

    // Add headers to forward request
    req.headers['x-user-id'] = decoded.userId;
    req.headers['x-username'] = decoded.username;
    req.headers['x-gateway-secret'] = process.env['GW_'+req.path.split('/')[1]]||'';
    next();
  });
};

module.exports = authenticateToken;
