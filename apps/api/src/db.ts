import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
import type { Answer, GuessVerdict, SoupListItem, Stats } from '@turtlesoup/shared';
import { config } from './config.js';
import { builtinSoups } from './soups.js';

export interface SoupRow {
  id: string;
  title: string;
  surface: string;
  base: string;
  difficulty: number;
  builtin: number;
}

fs.mkdirSync(config.dataDir, { recursive: true });

export const db = new Database(path.join(config.dataDir, 'turtlesoup.db'));
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');

db.exec(`
CREATE TABLE IF NOT EXISTS soups (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  surface     TEXT NOT NULL,
  base        TEXT NOT NULL,
  difficulty  INTEGER NOT NULL DEFAULT 3,
  builtin     INTEGER NOT NULL DEFAULT 0,
  createdAt   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS games (
  id          TEXT PRIMARY KEY,
  roomCode    TEXT NOT NULL,
  soupId      TEXT NOT NULL,
  soupTitle   TEXT NOT NULL,
  soupSurface TEXT NOT NULL,
  soupBase    TEXT NOT NULL,
  startedAt   INTEGER NOT NULL,
  endedAt     INTEGER,
  revealed    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS questions (
  id          TEXT PRIMARY KEY,
  gameId      TEXT NOT NULL,
  playerId    TEXT NOT NULL,
  nickname    TEXT NOT NULL,
  text        TEXT NOT NULL,
  answer      TEXT,
  createdAt   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS guesses (
  id          TEXT PRIMARY KEY,
  gameId      TEXT NOT NULL,
  playerId    TEXT NOT NULL,
  nickname    TEXT NOT NULL,
  text        TEXT NOT NULL,
  verdict     TEXT,
  createdAt   INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_questions_game ON questions(gameId);
CREATE INDEX IF NOT EXISTS idx_guesses_game ON guesses(gameId);
CREATE INDEX IF NOT EXISTS idx_games_started ON games(startedAt);
`);

const upsertBuiltin = db.prepare(`
INSERT INTO soups (id, title, surface, base, difficulty, builtin, createdAt)
VALUES (@id, @title, @surface, @base, @difficulty, 1, @createdAt)
ON CONFLICT(id) DO UPDATE SET
  title = excluded.title,
  surface = excluded.surface,
  base = excluded.base,
  difficulty = excluded.difficulty,
  builtin = 1
`);

const seed = db.transaction(() => {
  const now = Date.now();
  for (const soup of builtinSoups) {
    upsertBuiltin.run({ ...soup, createdAt: now });
  }
});
seed();

const listSoupsStmt = db.prepare(`
SELECT id, title, difficulty, builtin
FROM soups
ORDER BY builtin DESC, createdAt DESC
LIMIT 300
`);

const getSoupStmt = db.prepare(`
SELECT id, title, surface, base, difficulty, builtin FROM soups WHERE id = ?
`);

const insertCustomStmt = db.prepare(`
INSERT INTO soups (id, title, surface, base, difficulty, builtin, createdAt)
VALUES (?, ?, ?, ?, 3, 0, ?)
`);

const insertGameStmt = db.prepare(`
INSERT INTO games (id, roomCode, soupId, soupTitle, soupSurface, soupBase, startedAt, revealed)
VALUES (?, ?, ?, ?, ?, ?, ?, 0)
`);

const finishGameStmt = db.prepare(`
UPDATE games SET endedAt = ?, revealed = ? WHERE id = ?
`);

const insertQuestionStmt = db.prepare(`
INSERT INTO questions (id, gameId, playerId, nickname, text, answer, createdAt)
VALUES (?, ?, ?, ?, ?, NULL, ?)
`);

const answerQuestionStmt = db.prepare(`UPDATE questions SET answer = ? WHERE id = ?`);

const insertGuessStmt = db.prepare(`
INSERT INTO guesses (id, gameId, playerId, nickname, text, verdict, createdAt)
VALUES (?, ?, ?, ?, ?, NULL, ?)
`);

const judgeGuessStmt = db.prepare(`UPDATE guesses SET verdict = ? WHERE id = ?`);

const countStmt = (table: string) => db.prepare(`SELECT COUNT(*) AS c FROM ${table}`);

export function listSoups(): SoupListItem[] {
  const rows = listSoupsStmt.all() as Array<{
    id: string;
    title: string;
    difficulty: number;
    builtin: number;
  }>;
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    difficulty: r.difficulty,
    builtin: r.builtin === 1,
  }));
}

export function getSoup(id: string): SoupRow | undefined {
  return getSoupStmt.get(id) as SoupRow | undefined;
}

export function insertCustomSoup(input: {
  title: string;
  surface: string;
  base: string;
}): SoupRow {
  const id = `custom-${randomUUID()}`;
  insertCustomStmt.run(id, input.title, input.surface, input.base, Date.now());
  return { id, title: input.title, surface: input.surface, base: input.base, difficulty: 3, builtin: 0 };
}

export function createGame(
  roomCode: string,
  soup: { id: string; title: string; surface: string; base: string }
): string {
  const id = randomUUID();
  insertGameStmt.run(id, roomCode, soup.id, soup.title, soup.surface, soup.base, Date.now());
  return id;
}

export function finishGame(gameId: string, revealed: boolean): void {
  finishGameStmt.run(Date.now(), revealed ? 1 : 0, gameId);
}

export function logQuestion(input: {
  id: string;
  gameId: string;
  playerId: string;
  nickname: string;
  text: string;
}): void {
  insertQuestionStmt.run(input.id, input.gameId, input.playerId, input.nickname, input.text, Date.now());
}

export function answerQuestion(id: string, answer: Answer): void {
  answerQuestionStmt.run(answer, id);
}

export function logGuess(input: {
  id: string;
  gameId: string;
  playerId: string;
  nickname: string;
  text: string;
}): void {
  insertGuessStmt.run(input.id, input.gameId, input.playerId, input.nickname, input.text, Date.now());
}

export function judgeGuess(id: string, verdict: GuessVerdict): void {
  judgeGuessStmt.run(verdict, id);
}

export function getStats(): Stats {
  const soups = (countStmt('soups').get() as { c: number }).c;
  const games = (countStmt('games').get() as { c: number }).c;
  const questions = (countStmt('questions').get() as { c: number }).c;
  return { soups, games, questions };
}

export function closeDb(): void {
  try {
    db.close();
  } catch {
    /* already closed */
  }
}
