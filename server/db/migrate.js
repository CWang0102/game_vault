import { getDb, saveDatabase } from './database.js';

export async function runMigrations() {
  const db = getDb();

  // 1. Add role column to users if not exists
  try {
    const tableInfo = db.prepare('PRAGMA table_info(users)').all();
    const hasRole = tableInfo.some(col => col.name === 'role');
    if (!hasRole) {
      db.prepare("ALTER TABLE users ADD COLUMN role TEXT CHECK(role IN ('root', 'user')) DEFAULT 'user'").run();
      console.log('Added role column to users table');
    }
  } catch (e) {
    // Column may already exist in some DBs
  }

  // 2. Add status column to users if not exists
  try {
    const tableInfo = db.prepare('PRAGMA table_info(users)').all();
    const hasStatus = tableInfo.some(col => col.name === 'status');
    if (!hasStatus) {
      db.prepare("ALTER TABLE users ADD COLUMN status TEXT CHECK(status IN ('pending', 'approved', 'rejected')) DEFAULT 'pending'").run();
      console.log('Added status column to users table');
    }
  } catch (e) {
    // Column may already exist in some DBs
  }

  // 3. Add cover_url column to games if not exists
  try {
    const tableInfo = db.prepare('PRAGMA table_info(games)').all();
    const hasCoverUrl = tableInfo.some(col => col.name === 'cover_url');
    if (!hasCoverUrl) {
      db.prepare('ALTER TABLE games ADD COLUMN cover_url TEXT').run();
      console.log('Added cover_url column to games table');
    }
  } catch (e) {
    console.error('Migration error (cover_url):', e.message);
  }

  // 4. Remove user_id (legacy per-user schema) column from games (all users now share a common game library)
  try {
    const tableInfo = db.prepare('PRAGMA table_info(games)').all();
    const hasUserId = tableInfo.some(col => col.name === 'user_id');
    if (hasUserId) {
      console.log('Migrating games table to remove user_id column...');

      // Create new games table without user_id
      db.prepare(`
        CREATE TABLE games_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          title TEXT NOT NULL,
          status TEXT CHECK(status IN ('completed', 'to_play', 'given_up', 'playing')) DEFAULT 'to_play',
          rating INTEGER CHECK(rating >= 1 AND rating <= 5),
          comment TEXT,
          cover_url TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
      `).run();

      // Copy data without user_id
      db.prepare(`
        INSERT INTO games_new (id, title, status, rating, comment, cover_url, created_at, updated_at)
        SELECT id, title, status, rating, comment, cover_url, created_at, updated_at FROM games
      `).run();

      // Drop old table and rename
      db.prepare('DROP TABLE games').run();
      db.prepare('ALTER TABLE games_new RENAME TO games').run();

      console.log('Games table migrated: user_id column removed');
    }
  } catch (e) {
    console.error('Migration error (remove user_id):', e.message);
  }

  saveDatabase();
  console.log('Migrations complete');
}
