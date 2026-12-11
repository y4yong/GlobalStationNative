import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { pool } from './db.js';

const migrationPath = fileURLToPath(new URL('../sql/023_episode_media_track_columns.sql', import.meta.url));

try {
  await pool.query(await readFile(path.resolve(migrationPath), 'utf8'));
  console.log('Episode subtitle and dubbing track columns are present.');
} finally {
  await pool.end();
}
