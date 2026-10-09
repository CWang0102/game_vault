import express from 'express';
import { body, param, query, validationResult } from 'express-validator';
import { getDb } from '../db/database.js';
import { authenticateToken, requireRoot } from '../middleware/auth.js';

const router = express.Router();

router.use(authenticateToken);

// Validation rules
const gameStatusValues = ['completed', 'to_play', 'playing', 'given_up'];

function isHalfStep(value) {
  const num = Number(value);
  return Math.abs(Math.round(num * 2) - num * 2) < 1e-6;
}

function normalizeRating(rating) {
  if (rating === undefined || rating === null || rating === '') return null;
  return Math.round(Number(rating) * 2) / 2;
}

const createGameValidation = [
  body('title').trim().notEmpty().withMessage('Game title is required'),
  body('status').optional().isIn(gameStatusValues).withMessage('Invalid status value'),
  body('rating').optional({ nullable: true }).isFloat({ min: 1, max: 5 }).withMessage('Rating must be between 1 and 5')
    .bail().custom(isHalfStep).withMessage('Rating must be a multiple of 0.5'),
  body('comment').optional({ nullable: true }).isString(),
  body('cover_url').optional({ nullable: true }).custom((value) => {
    if (!value) return true;
    try {
      const url = new URL(value);
      if (url.hostname !== 'images.igdb.com') throw new Error();
      return true;
    } catch {
      throw new Error('Cover image must be from images.igdb.com');
    }
  }),
];

const updateGameValidation = [
  param('id').isInt().withMessage('Invalid game ID'),
  body('title').optional().trim().notEmpty().withMessage('Game title cannot be empty'),
  body('status').optional().isIn(gameStatusValues).withMessage('Invalid status value'),
  body('rating').optional({ nullable: true }).isFloat({ min: 1, max: 5 }).withMessage('Rating must be between 1 and 5')
    .bail().custom(isHalfStep).withMessage('Rating must be a multiple of 0.5'),
  body('comment').optional({ nullable: true }).isString(),
  body('cover_url').optional({ nullable: true }).custom((value) => {
    if (!value) return true;
    try {
      const url = new URL(value);
      if (url.hostname !== 'images.igdb.com') throw new Error();
      return true;
    } catch {
      throw new Error('Cover image must be from images.igdb.com');
    }
  }),
];

const listValidation = [
  query('status').optional().isIn(gameStatusValues).withMessage('Invalid status filter'),
  query('search').optional().isString(),
];

// List games - all users see the same games
router.get('/', listValidation, (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ error: errors.array()[0].msg });
    }

    const db = getDb();
    const { status, search } = req.query;
    let queryStr = 'SELECT * FROM games';
    const params = [];
    const conditions = [];

    if (status) {
      conditions.push('status = ?');
      params.push(status);
    }

    if (search) {
      conditions.push('title LIKE ?');
      params.push(`%${search}%`);
    }

    if (conditions.length > 0) {
      queryStr += ' WHERE ' + conditions.join(' AND ');
    }

    queryStr += ` ORDER BY CASE status
      WHEN 'to_play' THEN 1
      WHEN 'playing' THEN 2
      WHEN 'completed' THEN 3
      WHEN 'given_up' THEN 4
      ELSE 5
    END, created_at DESC`;

    const games = db.prepare(queryStr).all(...params);
    res.json({ games });
  } catch (err) {
    next(err);
  }
});

// Create game - root only
router.post('/', requireRoot, createGameValidation, (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ error: errors.array()[0].msg });
    }

    const db = getDb();
    const { title, status, rating, comment, cover_url } = req.body;

    // Check for duplicate game (case-insensitive)
    const existingGame = db.prepare('SELECT id FROM games WHERE LOWER(title) = LOWER(?)').get(title.trim());
    if (existingGame) {
      return res.status(409).json({ error: 'This game is already in the vault' });
    }

    const result = db.prepare(`
      INSERT INTO games (title, status, rating, comment, cover_url)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      title.trim(),
      status || 'to_play',
      normalizeRating(rating),
      comment?.trim() || null,
      cover_url || null
    );

    const game = db.prepare('SELECT * FROM games WHERE id = ?').get(result.lastInsertRowid);
    res.status(201).json({ game });
  } catch (err) {
    next(err);
  }
});

// Update game - root only
router.put('/:id', requireRoot, updateGameValidation, (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ error: errors.array()[0].msg });
    }

    const db = getDb();
    const gameId = parseInt(req.params.id, 10);
    const { title, status, rating, comment, cover_url } = req.body;

    const existingGame = db.prepare('SELECT * FROM games WHERE id = ?').get(gameId);
    if (!existingGame) {
      return res.status(404).json({ error: 'Game not found' });
    }

    db.prepare(`
      UPDATE games
      SET title = COALESCE(?, title),
          status = COALESCE(?, status),
          rating = COALESCE(?, rating),
          comment = COALESCE(?, comment),
          cover_url = COALESCE(?, cover_url),
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      title?.trim() || null,
      status || null,
      normalizeRating(rating),
      comment?.trim() || null,
      cover_url !== undefined ? (cover_url || null) : null,
      gameId
    );

    const game = db.prepare('SELECT * FROM games WHERE id = ?').get(gameId);
    res.json({ game });
  } catch (err) {
    next(err);
  }
});

// Delete game - root only
router.delete('/:id', requireRoot, (req, res, next) => {
  try {
    const db = getDb();
    const gameId = parseInt(req.params.id, 10);

    if (isNaN(gameId)) {
      return res.status(400).json({ error: 'Invalid game ID' });
    }

    const existingGame = db.prepare('SELECT * FROM games WHERE id = ?').get(gameId);
    if (!existingGame) {
      return res.status(404).json({ error: 'Game not found' });
    }

    db.prepare('DELETE FROM games WHERE id = ?').run(gameId);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

export default router;
