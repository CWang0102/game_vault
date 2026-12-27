import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

// Give each test file its own throwaway database so tests never touch
// server/database.sqlite. Runs before the test file imports db/database.js.
const dir = mkdtempSync(join(tmpdir(), 'game-vault-test-'));
process.env.DATABASE_PATH = join(dir, 'database.sqlite');

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});
