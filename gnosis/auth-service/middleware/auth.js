const jwt = require('jsonwebtoken');

function authenticateToken(req, res, next) {
  const authHeader = req.headers.authorization;
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'unauthorized' });
  }

  jwt.verify(token, require('../../common/identity').verify,require('../../common/identity').options,(err, decoded) => {
    if (err) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    req.user = decoded;
    next();
  });
}

module.exports = {
  authenticateToken,
};
