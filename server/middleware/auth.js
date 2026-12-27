import jwt from 'jsonwebtoken';
import { getDb } from '../db/database.js';

const isProduction = process.env.NODE_ENV === 'production';
const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret';

if (isProduction && !process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET environment variable must be set in production');
}

export function authenticateToken(req, res, next) {
  // Support both Bearer token in Authorization header and httpOnly cookie
  let token = req.cookies?.token;

  if (!token) {
    const authHeader = req.headers['authorization'];
    token = authHeader && authHeader.split(' ')[1];
  }

  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  let user;
  try {
    user = jwt.verify(token, JWT_SECRET);
  } catch (err) {
    return res.status(403).json({ error: 'Invalid or expired token' });
  }

  // Re-check the account on every request so deleted, pending or rejected
  // users lose access immediately instead of when their token expires
  try {
    const db = getDb();
    const account = db.prepare('SELECT status FROM users WHERE id = ?').get(user.id);
    if (!account || account.status === 'pending' || account.status === 'rejected') {
      return res.status(403).json({ error: 'Account is not active' });
    }
  } catch (err) {
    return next(err);
  }

  req.user = user;
  next();
}

export function requireRoot(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    const db = getDb();
    const user = db.prepare('SELECT role FROM users WHERE id = ?').get(req.user.id);
    if (!user || user.role !== 'root') {
      return res.status(403).json({ error: 'Root access required' });
    }
    next();
  } catch (err) {
    next(err);
  }
}

export function generateToken(user) {
  return jwt.sign(
    { id: user.id, email: user.email, role: user.role },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

export function tokenOptions() {
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'strict' : 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days in milliseconds
    path: '/',
  };
}
