import fs from 'fs/promises';
import mysql, { type Pool, type PoolConnection, type ResultSetHeader, type RowDataPacket } from 'mysql2/promise';
import path from 'path';
import type {
  AdminUserSummary,
  CounterState,
  CursorState,
  CustomGridData,
  KnittingProject,
  LibraryFolder,
  PatternNote,
  PatternSourceType,
  ProjectPatternStateSnapshot,
  UserPreferences,
  UserRole,
} from '../src/types/pattern.ts';

export interface UserRecord {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  passwordHash: string;
  tokenVersion: number;
  resetTokenHash?: string | null;
  resetTokenExpiresAt?: number | null;
  lastActivePatternId: string | null;
  lastActiveProjectId?: string | null;
  pinnedPatternIds?: string[];
  preferences?: UserPreferences;
  createdAt: number;
}

export interface PatternMetadataRecord {
  id: string;
  ownerId: string;
  name: string;
  sourceType: PatternSourceType;
  mimeType: string;
  pageCount: number;
  thumbnailDataUrl?: string | null;
  folderId?: string | null;
  hasGridData?: boolean;
  isPublic?: boolean;
  sharedWithUserIds: string[];
  isSample?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface UserPatternStateRecord {
  userId: string;
  patternId: string;
  currentPage: number;
  cursor: CursorState;
  counters: CounterState;
  notes: PatternNote[];
  updatedAt: number;
  lastAccessedAt?: number | null;
}

export interface AccessiblePatternRow {
  pattern: PatternMetadataRecord;
  ownerUsername: string;
  ownerDisplayName: string;
  sharedWithUsernames: string[];
  state: UserPatternStateRecord | null;
}

export class DatabaseUnavailableError extends Error {
  constructor(message = 'Local MySQL database is not reachable. Check your .env MySQL settings.', options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'DatabaseUnavailableError';
  }
}

interface LegacyStoreSchema {
  users?: Record<string, Partial<UserRecord>>;
  patterns?: Record<string, Partial<PatternMetadataRecord>>;
  states?: Record<string, Partial<UserPatternStateRecord>>;
}

interface MysqlConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

const LEGACY_DATA_DIR = path.resolve(process.cwd(), 'data');
const LEGACY_FILES_DIR = path.resolve(LEGACY_DATA_DIR, 'files');
const LEGACY_STORE_PATH = path.resolve(LEGACY_DATA_DIR, 'store.json');

let pool: Pool | null = null;
let initPromise: Promise<Pool> | null = null;

function getMysqlConfig(): MysqlConfig {
  const host = (process.env.MYSQL_HOST || '127.0.0.1').trim();
  const portRaw = Number(process.env.MYSQL_PORT || '3306');
  const port = Number.isFinite(portRaw) && portRaw > 0 ? Math.floor(portRaw) : 3306;
  const user = (process.env.MYSQL_USER || 'rowline').trim();
  const password = process.env.MYSQL_PASSWORD ?? '';
  const database = (process.env.MYSQL_DATABASE || 'rowline').trim();

  if (!/^[a-zA-Z0-9_]{1,64}$/.test(database)) {
    throw new Error('MYSQL_DATABASE must be 1–64 alphanumeric or underscore characters.');
  }

  return { host, port, user, password, database };
}

function isConnFailure(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: string }).code;
  return (
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND' ||
    code === 'ETIMEDOUT' ||
    code === 'EHOSTUNREACH' ||
    code === 'PROTOCOL_CONNECTION_LOST' ||
    code === 'ER_ACCESS_DENIED_ERROR' ||
    code === 'ER_BAD_DB_ERROR'
  );
}

function wrapDbError(err: unknown, context: string): never {
  if (err instanceof DatabaseUnavailableError) throw err;
  console.error(`[MySQL] ${context}:`, err);
  if (isConnFailure(err)) {
    throw new DatabaseUnavailableError(
      'Unable to connect to local MySQL database. Verify MySQL is running and .env MYSQL_* settings are correct.',
      { cause: err }
    );
  }
  throw new Error('Database operation failed.', { cause: err });
}

function resolveSafeLegacyFilePath(patternId: string): string {
  if (!/^[a-zA-Z0-9_-]{4,80}$/.test(patternId)) {
    throw new Error('Invalid pattern ID');
  }
  const resolved = path.resolve(LEGACY_FILES_DIR, `${patternId}.bin`);
  if (!resolved.startsWith(LEGACY_FILES_DIR + path.sep)) {
    throw new Error('Unsafe pattern file path');
  }
  return resolved;
}

function parseJsonCol<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }
  if (typeof raw === 'object') {
    return raw as T;
  }
  return fallback;
}

function mapUserRow(row: RowDataPacket): UserRecord {
  return {
    id: String(row.id),
    username: String(row.username),
    displayName: String(row.display_name),
    role: row.role === 'admin' ? 'admin' : 'user',
    passwordHash: String(row.password_hash),
    tokenVersion: Number(row.token_version ?? 0),
    resetTokenHash: row.reset_token_hash ? String(row.reset_token_hash) : null,
    resetTokenExpiresAt:
      row.reset_token_expires_at !== null && row.reset_token_expires_at !== undefined
        ? Number(row.reset_token_expires_at)
        : null,
    lastActivePatternId: row.last_active_pattern_id ? String(row.last_active_pattern_id) : null,
    lastActiveProjectId: row.last_active_project_id ? String(row.last_active_project_id) : null,
    pinnedPatternIds: parseJsonCol<string[]>(row.pinned_pattern_ids, []).filter(
      (id): id is string => typeof id === 'string' && id.length > 0
    ),
    preferences: parseJsonCol<UserPreferences | undefined>(row.preferences_json, undefined),
    createdAt: Number(row.created_at),
  };
}

async function createSchemaTables(dbPool: Pool): Promise<void> {
  await dbPool.execute(`
    CREATE TABLE IF NOT EXISTS users (
      id VARCHAR(64) NOT NULL PRIMARY KEY,
      username VARCHAR(64) NOT NULL UNIQUE,
      display_name VARCHAR(128) NOT NULL,
      role ENUM('admin', 'user') NOT NULL DEFAULT 'user',
      password_hash VARCHAR(255) NOT NULL,
      token_version INT NOT NULL DEFAULT 0,
      reset_token_hash VARCHAR(128) NULL,
      reset_token_expires_at BIGINT NULL,
      last_active_pattern_id VARCHAR(80) NULL,
      last_active_project_id VARCHAR(80) NULL,
      pinned_pattern_ids JSON NULL,
      preferences_json JSON NULL,
      created_at BIGINT NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await dbPool.execute(`
    CREATE TABLE IF NOT EXISTS user_sessions (
      token_hash CHAR(64) NOT NULL PRIMARY KEY,
      user_id VARCHAR(64) NOT NULL,
      token_version INT NOT NULL DEFAULT 0,
      expires_at BIGINT NOT NULL,
      created_at BIGINT NOT NULL,
      INDEX idx_user_sessions_user (user_id),
      INDEX idx_user_sessions_expires (expires_at),
      CONSTRAINT fk_user_sessions_user
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await dbPool.execute(`
    CREATE TABLE IF NOT EXISTS patterns (
      id VARCHAR(80) NOT NULL PRIMARY KEY,
      owner_id VARCHAR(64) NOT NULL,
      name VARCHAR(255) NOT NULL,
      source_type ENUM('pdf', 'image') NOT NULL,
      mime_type VARCHAR(128) NOT NULL,
      page_count INT NOT NULL DEFAULT 1,
      thumbnail_data_url MEDIUMTEXT NULL,
      grid_data_json LONGTEXT NULL,
      is_public TINYINT(1) NOT NULL DEFAULT 0,
      is_sample TINYINT(1) NOT NULL DEFAULT 0,
      created_at BIGINT NOT NULL,
      updated_at BIGINT NOT NULL,
      INDEX idx_patterns_owner (owner_id),
      INDEX idx_patterns_public (is_public),
      CONSTRAINT fk_patterns_owner
        FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await dbPool.execute(`
    CREATE TABLE IF NOT EXISTS pattern_files (
      pattern_id VARCHAR(80) NOT NULL PRIMARY KEY,
      file_data LONGBLOB NOT NULL,
      CONSTRAINT fk_pattern_files_pattern
        FOREIGN KEY (pattern_id) REFERENCES patterns (id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await dbPool.execute(`
    CREATE TABLE IF NOT EXISTS pattern_shares (
      pattern_id VARCHAR(80) NOT NULL,
      user_id VARCHAR(64) NOT NULL,
      PRIMARY KEY (pattern_id, user_id),
      INDEX idx_pattern_shares_user (user_id),
      CONSTRAINT fk_pattern_shares_pattern
        FOREIGN KEY (pattern_id) REFERENCES patterns (id) ON DELETE CASCADE,
      CONSTRAINT fk_pattern_shares_user
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await dbPool.execute(`
    CREATE TABLE IF NOT EXISTS user_pattern_states (
      user_id VARCHAR(64) NOT NULL,
      pattern_id VARCHAR(80) NOT NULL,
      current_page INT NOT NULL DEFAULT 1,
      cursor_json JSON NOT NULL,
      counters_json JSON NOT NULL,
      notes_json JSON NOT NULL,
      updated_at BIGINT NOT NULL,
      last_accessed_at BIGINT NULL,
      PRIMARY KEY (user_id, pattern_id),
      CONSTRAINT fk_ups_user
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
      CONSTRAINT fk_ups_pattern
        FOREIGN KEY (pattern_id) REFERENCES patterns (id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await dbPool.execute(`
    CREATE TABLE IF NOT EXISTS library_folders (
      id VARCHAR(80) NOT NULL PRIMARY KEY,
      user_id VARCHAR(64) NOT NULL,
      name VARCHAR(120) NOT NULL,
      parent_id VARCHAR(80) NULL,
      created_at BIGINT NOT NULL,
      updated_at BIGINT NOT NULL,
      INDEX idx_library_folders_user (user_id),
      INDEX idx_library_folders_parent (parent_id),
      CONSTRAINT fk_library_folders_user
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
      CONSTRAINT fk_library_folders_parent
        FOREIGN KEY (parent_id) REFERENCES library_folders (id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await dbPool.execute(`
    CREATE TABLE IF NOT EXISTS user_pattern_folders (
      user_id VARCHAR(64) NOT NULL,
      pattern_id VARCHAR(80) NOT NULL,
      folder_id VARCHAR(80) NOT NULL,
      PRIMARY KEY (user_id, pattern_id),
      INDEX idx_upf_folder (folder_id),
      CONSTRAINT fk_upf_user
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
      CONSTRAINT fk_upf_pattern
        FOREIGN KEY (pattern_id) REFERENCES patterns (id) ON DELETE CASCADE,
      CONSTRAINT fk_upf_folder
        FOREIGN KEY (folder_id) REFERENCES library_folders (id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await dbPool.execute(`
    CREATE TABLE IF NOT EXISTS knitting_projects (
      id VARCHAR(80) NOT NULL PRIMARY KEY,
      owner_id VARCHAR(64) NOT NULL,
      name VARCHAR(255) NOT NULL,
      pattern_ids_json JSON NOT NULL,
      active_pattern_id VARCHAR(80) NULL,
      pinned_pattern_ids_json JSON NOT NULL,
      pattern_states_json LONGTEXT NOT NULL,
      created_at BIGINT NOT NULL,
      updated_at BIGINT NOT NULL,
      INDEX idx_kp_owner (owner_id),
      CONSTRAINT fk_kp_owner
        FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await ensureColumnExists(dbPool, 'users', 'last_active_project_id', 'VARCHAR(80) NULL');
  await ensureColumnExists(dbPool, 'users', 'pinned_pattern_ids', 'JSON NULL');
  await ensureColumnExists(dbPool, 'users', 'preferences_json', 'JSON NULL');
  await ensureColumnExists(dbPool, 'patterns', 'thumbnail_data_url', 'MEDIUMTEXT NULL');
  await ensureColumnExists(dbPool, 'patterns', 'grid_data_json', 'LONGTEXT NULL');
  await ensureColumnExists(dbPool, 'patterns', 'is_public', 'TINYINT(1) NOT NULL DEFAULT 0');
  await ensureColumnExists(dbPool, 'user_pattern_states', 'last_accessed_at', 'BIGINT NULL');
}

async function ensureColumnExists(
  dbPool: Pool,
  tableName: 'users' | 'patterns' | 'user_pattern_states',
  columnName: string,
  columnDefinitionSql: string
): Promise<void> {
  const [rows] = await dbPool.execute<RowDataPacket[]>(
    `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?
     LIMIT 1`,
    [tableName, columnName]
  );
  if (rows.length === 0) {
    await dbPool.execute(
      `ALTER TABLE \`${tableName}\` ADD COLUMN \`${columnName}\` ${columnDefinitionSql}`
    );
  }
}

export async function migrateLegacyStoreToMysql(dbPool?: Pool): Promise<{
  migrated: boolean;
  users: number;
  patterns: number;
  states: number;
}> {
  let exists = false;
  try {
    await fs.access(LEGACY_STORE_PATH);
    exists = true;
  } catch {
    exists = false;
  }
  if (!exists) {
    return { migrated: false, users: 0, patterns: 0, states: 0 };
  }

  const activePool = dbPool ?? (await getPool());
  const raw = await fs.readFile(LEGACY_STORE_PATH, 'utf8');
  const parsed = JSON.parse(raw) as LegacyStoreSchema;

  const userList = Object.values(parsed.users || {});
  const patternList = Object.values(parsed.patterns || {});
  const stateList = Object.values(parsed.states || {});

  let migratedUsers = 0;
  let migratedPatterns = 0;
  let migratedStates = 0;

  const conn = await activePool.getConnection();
  try {
    await conn.beginTransaction();

    for (const u of userList) {
      if (!u?.id || !u?.username || !u?.passwordHash) continue;
      const [res] = await conn.execute<ResultSetHeader>(
        `INSERT IGNORE INTO users (
          id, username, display_name, role, password_hash, token_version,
          reset_token_hash, reset_token_expires_at, last_active_pattern_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          u.id,
          u.username,
          u.displayName || u.username,
          u.role === 'admin' ? 'admin' : 'user',
          u.passwordHash,
          typeof u.tokenVersion === 'number' ? u.tokenVersion : 0,
          u.resetTokenHash ?? null,
          u.resetTokenExpiresAt ?? null,
          u.lastActivePatternId ?? null,
          typeof u.createdAt === 'number' ? u.createdAt : Date.now(),
        ]
      );
      migratedUsers += res.affectedRows;
    }

    for (const p of patternList) {
      if (!p?.id || !p?.ownerId || !p?.name) continue;
      let fileBuf = Buffer.alloc(0);
      try {
        fileBuf = await fs.readFile(resolveSafeLegacyFilePath(p.id));
      } catch {
        fileBuf = Buffer.alloc(0);
      }

      const [res] = await conn.execute<ResultSetHeader>(
        `INSERT IGNORE INTO patterns (
          id, owner_id, name, source_type, mime_type, page_count, is_sample, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          p.id,
          p.ownerId,
          p.name,
          p.sourceType === 'pdf' ? 'pdf' : 'image',
          p.mimeType || (p.sourceType === 'pdf' ? 'application/pdf' : 'image/png'),
          typeof p.pageCount === 'number' ? p.pageCount : 1,
          p.isSample ? 1 : 0,
          typeof p.createdAt === 'number' ? p.createdAt : Date.now(),
          typeof p.updatedAt === 'number' ? p.updatedAt : Date.now(),
        ]
      );
      migratedPatterns += res.affectedRows;

      if (fileBuf.length > 0) {
        await conn.execute(
          `INSERT IGNORE INTO pattern_files (pattern_id, file_data) VALUES (?, ?)`,
          [p.id, fileBuf]
        );
      }

      for (const sharedUid of p.sharedWithUserIds || []) {
        await conn.execute(
          `INSERT IGNORE INTO pattern_shares (pattern_id, user_id) VALUES (?, ?)`,
          [p.id, sharedUid]
        );
      }
    }

    for (const st of stateList) {
      if (!st?.userId || !st?.patternId || !st.cursor || !st.counters) continue;
      const [res] = await conn.execute<ResultSetHeader>(
        `INSERT IGNORE INTO user_pattern_states (
          user_id, pattern_id, current_page, cursor_json, counters_json, notes_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          st.userId,
          st.patternId,
          typeof st.currentPage === 'number' ? st.currentPage : 1,
          JSON.stringify(st.cursor),
          JSON.stringify(st.counters),
          JSON.stringify(Array.isArray(st.notes) ? st.notes : []),
          typeof st.updatedAt === 'number' ? st.updatedAt : Date.now(),
        ]
      );
      migratedStates += res.affectedRows;
    }

    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  await fs.rename(LEGACY_STORE_PATH, `${LEGACY_STORE_PATH}.migrated.${Date.now()}`).catch(() => {});
  return {
    migrated: true,
    users: migratedUsers,
    patterns: migratedPatterns,
    states: migratedStates,
  };
}

export async function getPool(): Promise<Pool> {
  if (pool) return pool;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const cfg = getMysqlConfig();
    let bootstrapConn: mysql.Connection | null = null;
    try {
      bootstrapConn = await mysql.createConnection({
        host: cfg.host,
        port: cfg.port,
        user: cfg.user,
        password: cfg.password,
        connectTimeout: 10000,
      });
      await bootstrapConn.execute(
        `CREATE DATABASE IF NOT EXISTS \`${cfg.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
      );
    } catch (err) {
      // If user already has a pre-created DB and lacks CREATE DATABASE privilege, proceed to connect directly
      const code = (err as { code?: string })?.code;
      if (code !== 'ER_DBACCESS_DENIED_ERROR' && code !== 'ER_ACCESS_DENIED_ERROR') {
        if (isConnFailure(err)) {
          throw new DatabaseUnavailableError(
            'Unable to connect to local MySQL database. Verify MySQL is running and .env MYSQL_* settings are correct.',
            { cause: err }
          );
        }
      }
    } finally {
      if (bootstrapConn) {
        await bootstrapConn.end().catch(() => {});
      }
    }

    const createdPool = mysql.createPool({
      host: cfg.host,
      port: cfg.port,
      user: cfg.user,
      password: cfg.password,
      database: cfg.database,
      waitForConnections: true,
      connectionLimit: 10,
      maxIdle: 10,
      idleTimeout: 60000,
      connectTimeout: 10000,
    });

    try {
      await createSchemaTables(createdPool);
      await migrateLegacyStoreToMysql(createdPool);
      pool = createdPool;
      return createdPool;
    } catch (err) {
      await createdPool.end().catch(() => {});
      wrapDbError(err, 'initialize schema');
    }
  })().catch((err) => {
    initPromise = null;
    throw err;
  });

  return initPromise;
}

export async function closePool(): Promise<void> {
  if (pool) {
    const p = pool;
    pool = null;
    initPromise = null;
    await p.end();
  }
}

export async function getAuthStatusCounts(): Promise<{ totalUsers: number; adminCount: number }> {
  try {
    const db = await getPool();
    const [rows] = await db.execute<RowDataPacket[]>(
      `SELECT COUNT(*) AS totalUsers, COALESCE(SUM(CASE WHEN role = 'admin' THEN 1 ELSE 0 END), 0) AS adminCount FROM users`
    );
    const row = rows[0];
    return {
      totalUsers: Number(row?.totalUsers ?? 0),
      adminCount: Number(row?.adminCount ?? 0),
    };
  } catch (err) {
    wrapDbError(err, 'getAuthStatusCounts');
  }
}

export async function findUserById(userId: string): Promise<UserRecord | null> {
  try {
    const db = await getPool();
    const [rows] = await db.execute<RowDataPacket[]>(
      `SELECT * FROM users WHERE id = ? LIMIT 1`,
      [userId]
    );
    return rows.length > 0 ? mapUserRow(rows[0]) : null;
  } catch (err) {
    wrapDbError(err, 'findUserById');
  }
}

export async function findUserByUsername(username: string): Promise<UserRecord | null> {
  try {
    const db = await getPool();
    const [rows] = await db.execute<RowDataPacket[]>(
      `SELECT * FROM users WHERE username = ? LIMIT 1`,
      [username]
    );
    return rows.length > 0 ? mapUserRow(rows[0]) : null;
  } catch (err) {
    wrapDbError(err, 'findUserByUsername');
  }
}

export async function createUser(user: UserRecord): Promise<void> {
  try {
    const db = await getPool();
    await db.execute(
      `INSERT INTO users (
        id, username, display_name, role, password_hash, token_version,
        reset_token_hash, reset_token_expires_at, last_active_pattern_id, pinned_pattern_ids, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        user.id,
        user.username,
        user.displayName,
        user.role,
        user.passwordHash,
        user.tokenVersion,
        user.resetTokenHash ?? null,
        user.resetTokenExpiresAt ?? null,
        user.lastActivePatternId ?? null,
        JSON.stringify(user.pinnedPatternIds ?? []),
        user.createdAt,
      ]
    );
  } catch (err) {
    wrapDbError(err, 'createUser');
  }
}

export async function updateUserPasswordAndBumpVersion(
  userId: string,
  passwordHash: string
): Promise<UserRecord | null> {
  try {
    const db = await getPool();
    await db.execute(
      `UPDATE users
       SET password_hash = ?,
           token_version = token_version + 1,
           reset_token_hash = NULL,
           reset_token_expires_at = NULL
       WHERE id = ?`,
      [passwordHash, userId]
    );
    return await findUserById(userId);
  } catch (err) {
    wrapDbError(err, 'updateUserPasswordAndBumpVersion');
  }
}

export async function saveUserResetToken(
  userId: string,
  tokenHash: string,
  expiresAt: number
): Promise<void> {
  try {
    const db = await getPool();
    await db.execute(
      `UPDATE users SET reset_token_hash = ?, reset_token_expires_at = ? WHERE id = ?`,
      [tokenHash, expiresAt, userId]
    );
  } catch (err) {
    wrapDbError(err, 'saveUserResetToken');
  }
}

export async function setUserLastActivePattern(userId: string, patternId: string | null): Promise<void> {
  try {
    const db = await getPool();
    await db.execute(`UPDATE users SET last_active_pattern_id = ? WHERE id = ?`, [
      patternId,
      userId,
    ]);
  } catch (err) {
    wrapDbError(err, 'setUserLastActivePattern');
  }
}

export async function setUserLastActiveProject(userId: string, projectId: string | null): Promise<void> {
  try {
    const db = await getPool();
    await db.execute(`UPDATE users SET last_active_project_id = ? WHERE id = ?`, [
      projectId,
      userId,
    ]);
  } catch (err) {
    wrapDbError(err, 'setUserLastActiveProject');
  }
}

export async function setUserPinnedPatterns(userId: string, pinnedPatternIds: string[]): Promise<void> {
  try {
    const db = await getPool();
    await db.execute(`UPDATE users SET pinned_pattern_ids = ? WHERE id = ?`, [
      JSON.stringify(pinnedPatternIds),
      userId,
    ]);
  } catch (err) {
    wrapDbError(err, 'setUserPinnedPatterns');
  }
}

export async function setUserPreferences(userId: string, preferences: UserPreferences): Promise<void> {
  try {
    const db = await getPool();
    await db.execute(`UPDATE users SET preferences_json = ? WHERE id = ?`, [
      JSON.stringify(preferences),
      userId,
    ]);
  } catch (err) {
    wrapDbError(err, 'setUserPreferences');
  }
}

export async function createUserSession(
  tokenHash: string,
  userId: string,
  tokenVersion: number,
  expiresAt: number
): Promise<void> {
  try {
    const db = await getPool();
    const now = Date.now();
    await db.execute(`DELETE FROM user_sessions WHERE expires_at <= ?`, [now]);
    await db.execute(
      `INSERT INTO user_sessions (token_hash, user_id, token_version, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         user_id = VALUES(user_id),
         token_version = VALUES(token_version),
         expires_at = VALUES(expires_at)`,
      [tokenHash, userId, tokenVersion, expiresAt, now]
    );
  } catch (err) {
    wrapDbError(err, 'createUserSession');
  }
}

export async function findUserSessionByTokenHash(tokenHash: string): Promise<{
  user: UserRecord;
  tokenVersion: number;
  expiresAt: number;
} | null> {
  try {
    const db = await getPool();
    const [rows] = await db.execute<RowDataPacket[]>(
      `SELECT u.*, s.token_version AS session_token_version, s.expires_at AS session_expires_at
       FROM user_sessions s
       INNER JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?
       LIMIT 1`,
      [tokenHash]
    );
    if (rows.length === 0) return null;
    const row = rows[0];
    return {
      user: mapUserRow(row),
      tokenVersion: Number(row.session_token_version ?? 0),
      expiresAt: Number(row.session_expires_at ?? 0),
    };
  } catch (err) {
    wrapDbError(err, 'findUserSessionByTokenHash');
  }
}

export async function touchUserSession(tokenHash: string, expiresAt: number): Promise<void> {
  try {
    const db = await getPool();
    await db.execute(`UPDATE user_sessions SET expires_at = ? WHERE token_hash = ?`, [
      expiresAt,
      tokenHash,
    ]);
  } catch (err) {
    wrapDbError(err, 'touchUserSession');
  }
}

export async function deleteUserSessionByTokenHash(tokenHash: string): Promise<void> {
  try {
    const db = await getPool();
    await db.execute(`DELETE FROM user_sessions WHERE token_hash = ?`, [tokenHash]);
  } catch (err) {
    wrapDbError(err, 'deleteUserSessionByTokenHash');
  }
}

export async function deleteUserSessionsForUser(userId: string): Promise<void> {
  try {
    const db = await getPool();
    await db.execute(`DELETE FROM user_sessions WHERE user_id = ?`, [userId]);
  } catch (err) {
    wrapDbError(err, 'deleteUserSessionsForUser');
  }
}

export async function claimInitialAdminForUser(userId: string): Promise<'claimed' | 'already_has_admin' | 'not_found'> {
  try {
    const db = await getPool();
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [adminRows] = await conn.execute<RowDataPacket[]>(
        `SELECT id FROM users WHERE role = 'admin' FOR UPDATE`
      );
      if (adminRows.length > 0) {
        await conn.rollback();
        return 'already_has_admin';
      }
      const [res] = await conn.execute<ResultSetHeader>(
        `UPDATE users SET role = 'admin' WHERE id = ?`,
        [userId]
      );
      if (res.affectedRows === 0) {
        await conn.rollback();
        return 'not_found';
      }
      await conn.commit();
      return 'claimed';
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  } catch (err) {
    wrapDbError(err, 'claimInitialAdminForUser');
  }
}

export async function listUserDirectory(
  excludeUserId: string
): Promise<Array<{ username: string; displayName: string }>> {
  try {
    const db = await getPool();
    const [rows] = await db.execute<RowDataPacket[]>(
      `SELECT username, display_name FROM users WHERE id <> ? ORDER BY username ASC`,
      [excludeUserId]
    );
    return rows.map((r) => ({
      username: String(r.username),
      displayName: String(r.display_name),
    }));
  } catch (err) {
    wrapDbError(err, 'listUserDirectory');
  }
}

export async function listAdminUsersWithStats(): Promise<{
  users: AdminUserSummary[];
  totalPatterns: number;
}> {
  try {
    const db = await getPool();
    const now = Date.now();
    const [userRows] = await db.execute<RowDataPacket[]>(
      `SELECT
        u.id,
        u.username,
        u.display_name,
        u.role,
        u.created_at,
        u.last_active_pattern_id,
        u.reset_token_hash,
        u.reset_token_expires_at,
        (SELECT COUNT(*) FROM patterns p WHERE p.owner_id = u.id) AS owned_count,
        (SELECT COUNT(*) FROM pattern_shares ps WHERE ps.user_id = u.id) AS shared_count
       FROM users u
       ORDER BY u.created_at ASC`
    );
    const [countRows] = await db.execute<RowDataPacket[]>(
      `SELECT COUNT(*) AS totalPatterns FROM patterns`
    );

    const users: AdminUserSummary[] = userRows.map((row) => {
      const expiresAt =
        row.reset_token_expires_at !== null && row.reset_token_expires_at !== undefined
          ? Number(row.reset_token_expires_at)
          : null;
      const hasActiveResetCode = Boolean(row.reset_token_hash && expiresAt && expiresAt > now);
      return {
        id: String(row.id),
        username: String(row.username),
        displayName: String(row.display_name),
        role: row.role === 'admin' ? 'admin' : 'user',
        createdAt: Number(row.created_at),
        lastActivePatternId: row.last_active_pattern_id ? String(row.last_active_pattern_id) : null,
        ownedPatternCount: Number(row.owned_count ?? 0),
        sharedPatternCount: Number(row.shared_count ?? 0),
        hasActiveResetCode,
        resetTokenExpiresAt: hasActiveResetCode ? expiresAt : null,
      };
    });

    return {
      users,
      totalPatterns: Number(countRows[0]?.totalPatterns ?? 0),
    };
  } catch (err) {
    wrapDbError(err, 'listAdminUsersWithStats');
  }
}

export async function getAdminUserSummaryById(userId: string): Promise<AdminUserSummary | null> {
  const { users } = await listAdminUsersWithStats();
  return users.find((u) => u.id === userId) || null;
}

export async function adminUpdateUser(
  targetId: string,
  patch: { displayName?: string; role?: UserRole }
): Promise<{
  status: 'ok' | 'not_found' | 'last_admin';
  user?: UserRecord;
  roleChanged?: boolean;
}> {
  try {
    const db = await getPool();
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [rows] = await conn.execute<RowDataPacket[]>(
        `SELECT * FROM users WHERE id = ? FOR UPDATE`,
        [targetId]
      );
      if (rows.length === 0) {
        await conn.rollback();
        return { status: 'not_found' };
      }
      const current = mapUserRow(rows[0]);
      const nextDisplayName = patch.displayName ?? current.displayName;
      const nextRole = patch.role ?? current.role;
      const roleChanged = nextRole !== current.role;

      if (current.role === 'admin' && nextRole === 'user') {
        const [admins] = await conn.execute<RowDataPacket[]>(
          `SELECT id FROM users WHERE role = 'admin' FOR UPDATE`
        );
        if (admins.length <= 1) {
          await conn.rollback();
          return { status: 'last_admin' };
        }
      }

      const nextVersion = roleChanged ? current.tokenVersion + 1 : current.tokenVersion;
      await conn.execute(
        `UPDATE users SET display_name = ?, role = ?, token_version = ? WHERE id = ?`,
        [nextDisplayName, nextRole, nextVersion, targetId]
      );
      await conn.commit();

      return {
        status: 'ok',
        roleChanged,
        user: {
          ...current,
          displayName: nextDisplayName,
          role: nextRole,
          tokenVersion: nextVersion,
        },
      };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  } catch (err) {
    wrapDbError(err, 'adminUpdateUser');
  }
}

export async function deleteUserCascade(targetId: string): Promise<'deleted' | 'not_found' | 'last_admin'> {
  try {
    const db = await getPool();
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [rows] = await conn.execute<RowDataPacket[]>(
        `SELECT id, role FROM users WHERE id = ? FOR UPDATE`,
        [targetId]
      );
      if (rows.length === 0) {
        await conn.rollback();
        return 'not_found';
      }
      if (rows[0].role === 'admin') {
        const [admins] = await conn.execute<RowDataPacket[]>(
          `SELECT id FROM users WHERE role = 'admin' FOR UPDATE`
        );
        if (admins.length <= 1) {
          await conn.rollback();
          return 'last_admin';
        }
      }

      // Clear last_active_pattern_id for any user pointing to a pattern owned by targetId
      await conn.execute(
        `UPDATE users u
         INNER JOIN patterns p ON u.last_active_pattern_id = p.id
         SET u.last_active_pattern_id = NULL
         WHERE p.owner_id = ?`,
        [targetId]
      );

      // ON DELETE CASCADE cleans up patterns, pattern_files, pattern_shares, user_pattern_states
      await conn.execute(`DELETE FROM users WHERE id = ?`, [targetId]);
      await conn.commit();
      return 'deleted';
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  } catch (err) {
    wrapDbError(err, 'deleteUserCascade');
  }
}

export async function listAccessiblePatternsForUser(userId: string): Promise<AccessiblePatternRow[]> {
  try {
    const db = await getPool();
    const [patternRows] = await db.execute<RowDataPacket[]>(
      `SELECT DISTINCT
        p.id,
        p.owner_id,
        p.name,
        p.source_type,
        p.mime_type,
        p.page_count,
        p.thumbnail_data_url,
        upf.folder_id,
        (p.grid_data_json IS NOT NULL) AS has_grid_data,
        p.is_public,
        p.is_sample,
        p.created_at,
        p.updated_at,
        owner_u.username AS owner_username,
        owner_u.display_name AS owner_display_name,
        ups.current_page,
        ups.cursor_json,
        ups.counters_json,
        ups.notes_json,
        ups.updated_at AS state_updated_at,
        ups.last_accessed_at AS state_last_accessed_at
       FROM patterns p
       INNER JOIN users owner_u ON owner_u.id = p.owner_id
       LEFT JOIN pattern_shares ps_self
         ON ps_self.pattern_id = p.id AND ps_self.user_id = ?
       LEFT JOIN user_pattern_states ups
         ON ups.pattern_id = p.id AND ups.user_id = ?
       LEFT JOIN user_pattern_folders upf
         ON upf.pattern_id = p.id AND upf.user_id = ?
       WHERE (p.owner_id = ? OR ps_self.user_id IS NOT NULL OR p.is_public = 1)
         AND p.source_type IN ('pdf', 'image')`,
      [userId, userId, userId, userId]
    );

    if (patternRows.length === 0) return [];

    const patternIds = patternRows.map((r) => String(r.id));
    const placeholders = patternIds.map(() => '?').join(', ');
    const [shareRows] = await db.execute<RowDataPacket[]>(
      `SELECT ps.pattern_id, ps.user_id, u.username
       FROM pattern_shares ps
       INNER JOIN users u ON u.id = ps.user_id
       WHERE ps.pattern_id IN (${placeholders})`,
      patternIds
    );

    const shareIdsByPattern = new Map<string, string[]>();
    const shareNamesByPattern = new Map<string, string[]>();
    for (const sr of shareRows) {
      const pid = String(sr.pattern_id);
      const ids = shareIdsByPattern.get(pid) ?? [];
      ids.push(String(sr.user_id));
      shareIdsByPattern.set(pid, ids);

      const names = shareNamesByPattern.get(pid) ?? [];
      names.push(String(sr.username));
      shareNamesByPattern.set(pid, names);
    }

    return patternRows.map((row) => {
      const pid = String(row.id);
      const hasState = row.state_updated_at !== null && row.state_updated_at !== undefined;
      const state: UserPatternStateRecord | null = hasState
        ? {
            userId,
            patternId: pid,
            currentPage: Number(row.current_page ?? 1),
            cursor: parseJsonCol<CursorState>(row.cursor_json, {} as CursorState),
            counters: parseJsonCol<CounterState>(row.counters_json, {} as CounterState),
            notes: parseJsonCol<PatternNote[]>(row.notes_json, []),
            updatedAt: Number(row.state_updated_at),
            lastAccessedAt:
              row.state_last_accessed_at !== null && row.state_last_accessed_at !== undefined
                ? Number(row.state_last_accessed_at)
                : null,
          }
        : null;

      return {
        pattern: {
          id: pid,
          ownerId: String(row.owner_id),
          name: String(row.name),
          sourceType: row.source_type === 'pdf' ? 'pdf' : 'image',
          mimeType: String(row.mime_type),
          pageCount: Number(row.page_count ?? 1),
          thumbnailDataUrl:
            typeof row.thumbnail_data_url === 'string' && row.thumbnail_data_url.length > 0
              ? row.thumbnail_data_url
              : null,
          folderId: row.folder_id ? String(row.folder_id) : null,
          hasGridData: Boolean(row.has_grid_data),
          isPublic: Boolean(row.is_public),
          sharedWithUserIds: shareIdsByPattern.get(pid) ?? [],
          isSample: Boolean(row.is_sample),
          createdAt: Number(row.created_at),
          updatedAt: Number(row.updated_at),
        },
        ownerUsername: String(row.owner_username),
        ownerDisplayName: String(row.owner_display_name || row.owner_username),
        sharedWithUsernames: shareNamesByPattern.get(pid) ?? [],
        state,
      };
    });
  } catch (err) {
    wrapDbError(err, 'listAccessiblePatternsForUser');
  }
}

export async function getAccessiblePatternForUser(
  patternId: string,
  userId: string
): Promise<{
  pattern: PatternMetadataRecord;
  state: UserPatternStateRecord | null;
} | null> {
  try {
    const db = await getPool();
    const [rows] = await db.execute<RowDataPacket[]>(
      `SELECT
        p.id,
        p.owner_id,
        p.name,
        p.source_type,
        p.mime_type,
        p.page_count,
        p.thumbnail_data_url,
        (p.grid_data_json IS NOT NULL) AS has_grid_data,
        p.is_public,
        p.is_sample,
        p.created_at,
        p.updated_at,
        ups.current_page,
        ups.cursor_json,
        ups.counters_json,
        ups.notes_json,
        ups.updated_at AS state_updated_at,
        ups.last_accessed_at AS state_last_accessed_at
       FROM patterns p
       LEFT JOIN pattern_shares ps
         ON ps.pattern_id = p.id AND ps.user_id = ?
       LEFT JOIN user_pattern_states ups
         ON ups.pattern_id = p.id AND ups.user_id = ?
       WHERE p.id = ? AND (p.owner_id = ? OR ps.user_id IS NOT NULL OR p.is_public = 1)
         AND p.source_type IN ('pdf', 'image')
       LIMIT 1`,
      [userId, userId, patternId, userId]
    );
    if (rows.length === 0) return null;
    const row = rows[0];

    const [shareRows] = await db.execute<RowDataPacket[]>(
      `SELECT user_id FROM pattern_shares WHERE pattern_id = ?`,
      [patternId]
    );

    const hasState = row.state_updated_at !== null && row.state_updated_at !== undefined;
    return {
      pattern: {
        id: String(row.id),
        ownerId: String(row.owner_id),
        name: String(row.name),
        sourceType: row.source_type === 'pdf' ? 'pdf' : 'image',
        mimeType: String(row.mime_type),
        pageCount: Number(row.page_count ?? 1),
        thumbnailDataUrl:
          typeof row.thumbnail_data_url === 'string' && row.thumbnail_data_url.length > 0
            ? row.thumbnail_data_url
            : null,
        hasGridData: Boolean(row.has_grid_data),
        isPublic: Boolean(row.is_public),
        sharedWithUserIds: shareRows.map((r) => String(r.user_id)),
        isSample: Boolean(row.is_sample),
        createdAt: Number(row.created_at),
        updatedAt: Number(row.updated_at),
      },
      state: hasState
        ? {
            userId,
            patternId,
            currentPage: Number(row.current_page ?? 1),
            cursor: parseJsonCol<CursorState>(row.cursor_json, {} as CursorState),
            counters: parseJsonCol<CounterState>(row.counters_json, {} as CounterState),
            notes: parseJsonCol<PatternNote[]>(row.notes_json, []),
            updatedAt: Number(row.state_updated_at),
            lastAccessedAt:
              row.state_last_accessed_at !== null && row.state_last_accessed_at !== undefined
                ? Number(row.state_last_accessed_at)
                : null,
          }
        : null,
    };
  } catch (err) {
    wrapDbError(err, 'getAccessiblePatternForUser');
  }
}

export async function getPatternMetaById(patternId: string): Promise<PatternMetadataRecord | null> {
  try {
    const db = await getPool();
    const [rows] = await db.execute<RowDataPacket[]>(
      `SELECT
        id, owner_id, name, source_type, mime_type, page_count,
        thumbnail_data_url, (grid_data_json IS NOT NULL) AS has_grid_data,
        is_public, is_sample, created_at, updated_at
       FROM patterns WHERE id = ? LIMIT 1`,
      [patternId]
    );
    if (rows.length === 0) return null;
    const row = rows[0];
    const [shareRows] = await db.execute<RowDataPacket[]>(
      `SELECT user_id FROM pattern_shares WHERE pattern_id = ?`,
      [patternId]
    );
    return {
      id: String(row.id),
      ownerId: String(row.owner_id),
      name: String(row.name),
      sourceType: row.source_type === 'pdf' ? 'pdf' : 'image',
      mimeType: String(row.mime_type),
      pageCount: Number(row.page_count ?? 1),
      thumbnailDataUrl:
        typeof row.thumbnail_data_url === 'string' && row.thumbnail_data_url.length > 0
          ? row.thumbnail_data_url
          : null,
      hasGridData: Boolean(row.has_grid_data),
      isPublic: Boolean(row.is_public),
      sharedWithUserIds: shareRows.map((r) => String(r.user_id)),
      isSample: Boolean(row.is_sample),
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
    };
  } catch (err) {
    wrapDbError(err, 'getPatternMetaById');
  }
}

export async function readPatternGridData(patternId: string): Promise<CustomGridData | null> {
  try {
    const db = await getPool();
    const [rows] = await db.execute<RowDataPacket[]>(
      `SELECT grid_data_json FROM patterns WHERE id = ? LIMIT 1`,
      [patternId]
    );
    if (rows.length === 0 || !rows[0].grid_data_json) return null;
    return parseJsonCol<CustomGridData | null>(rows[0].grid_data_json, null);
  } catch (err) {
    wrapDbError(err, 'readPatternGridData');
  }
}

export async function createPatternWithState(
  meta: PatternMetadataRecord,
  fileBuf: Buffer,
  initialState: UserPatternStateRecord,
  gridDataJson: string | null = null
): Promise<void> {
  try {
    const db = await getPool();
    const conn: PoolConnection = await db.getConnection();
    try {
      await conn.beginTransaction();
      await conn.execute(
        `INSERT INTO patterns (
          id, owner_id, name, source_type, mime_type, page_count, thumbnail_data_url, grid_data_json, is_public, is_sample, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          meta.id,
          meta.ownerId,
          meta.name,
          meta.sourceType,
          meta.mimeType,
          meta.pageCount,
          meta.thumbnailDataUrl ?? null,
          gridDataJson,
          meta.isPublic ? 1 : 0,
          meta.isSample ? 1 : 0,
          meta.createdAt,
          meta.updatedAt,
        ]
      );
      if (fileBuf.length > 0) {
        await conn.execute(
          `INSERT INTO pattern_files (pattern_id, file_data) VALUES (?, ?)`,
          [meta.id, fileBuf]
        );
      }
      await conn.execute(
        `INSERT INTO user_pattern_states (
          user_id, pattern_id, current_page, cursor_json, counters_json, notes_json, updated_at, last_accessed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          initialState.userId,
          initialState.patternId,
          initialState.currentPage,
          JSON.stringify(initialState.cursor),
          JSON.stringify(initialState.counters),
          JSON.stringify(initialState.notes),
          initialState.updatedAt,
          initialState.lastAccessedAt ?? initialState.updatedAt,
        ]
      );
      await conn.execute(
        `UPDATE users SET last_active_pattern_id = ? WHERE id = ?`,
        [meta.id, meta.ownerId]
      );
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  } catch (err) {
    wrapDbError(err, 'createPatternWithState');
  }
}

export async function readPatternBinary(patternId: string): Promise<Buffer | null> {
  try {
    const db = await getPool();
    const [rows] = await db.execute<RowDataPacket[]>(
      `SELECT file_data FROM pattern_files WHERE pattern_id = ? LIMIT 1`,
      [patternId]
    );
    if (rows.length === 0 || !rows[0].file_data) return null;
    const raw = rows[0].file_data;
    return Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
  } catch (err) {
    wrapDbError(err, 'readPatternBinary');
  }
}

export async function touchUserPatternAccess(
  userId: string,
  patternId: string,
  accessedAt: number,
  fallbackState: UserPatternStateRecord
): Promise<void> {
  try {
    const db = await getPool();
    await db.execute(
      `INSERT INTO user_pattern_states (
        user_id, pattern_id, current_page, cursor_json, counters_json, notes_json, updated_at, last_accessed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        last_accessed_at = GREATEST(COALESCE(last_accessed_at, 0), VALUES(last_accessed_at))`,
      [
        userId,
        patternId,
        fallbackState.currentPage,
        JSON.stringify(fallbackState.cursor),
        JSON.stringify(fallbackState.counters),
        JSON.stringify(fallbackState.notes),
        fallbackState.updatedAt,
        accessedAt,
      ]
    );
  } catch (err) {
    wrapDbError(err, 'touchUserPatternAccess');
  }
}

export async function saveUserPatternState(
  userId: string,
  patternId: string,
  state: UserPatternStateRecord,
  ownerPageCount?: number
): Promise<void> {
  try {
    const db = await getPool();
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const accessedAt = state.lastAccessedAt ?? state.updatedAt;
      await conn.execute(
        `INSERT INTO user_pattern_states (
          user_id, pattern_id, current_page, cursor_json, counters_json, notes_json, updated_at, last_accessed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          current_page = VALUES(current_page),
          cursor_json = VALUES(cursor_json),
          counters_json = VALUES(counters_json),
          notes_json = VALUES(notes_json),
          updated_at = VALUES(updated_at),
          last_accessed_at = GREATEST(COALESCE(last_accessed_at, 0), VALUES(last_accessed_at))`,
        [
          userId,
          patternId,
          state.currentPage,
          JSON.stringify(state.cursor),
          JSON.stringify(state.counters),
          JSON.stringify(state.notes),
          state.updatedAt,
          accessedAt,
        ]
      );
      if (typeof ownerPageCount === 'number') {
        await conn.execute(
          `UPDATE patterns SET page_count = ? WHERE id = ? AND owner_id = ? AND page_count <> ?`,
          [ownerPageCount, patternId, userId, ownerPageCount]
        );
      }
      await conn.execute(`UPDATE users SET last_active_pattern_id = ? WHERE id = ?`, [
        patternId,
        userId,
      ]);
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  } catch (err) {
    wrapDbError(err, 'saveUserPatternState');
  }
}

export async function updatePatternMetadata(
  patternId: string,
  nextName: string,
  nextSharedUserIds: string[] | null,
  nextIsPublic: boolean | undefined,
  updatedAt: number
): Promise<string[]> {
  try {
    const db = await getPool();
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      if (typeof nextIsPublic === 'boolean') {
        await conn.execute(
          `UPDATE patterns SET name = ?, is_public = ?, updated_at = ? WHERE id = ?`,
          [nextName, nextIsPublic ? 1 : 0, updatedAt, patternId]
        );
      } else {
        await conn.execute(
          `UPDATE patterns SET name = ?, updated_at = ? WHERE id = ?`,
          [nextName, updatedAt, patternId]
        );
      }
      if (nextSharedUserIds !== null) {
        await conn.execute(`DELETE FROM pattern_shares WHERE pattern_id = ?`, [patternId]);
        for (const uid of nextSharedUserIds) {
          await conn.execute(
            `INSERT INTO pattern_shares (pattern_id, user_id) VALUES (?, ?)`,
            [patternId, uid]
          );
        }
      }
      const [shareRows] = await conn.execute<RowDataPacket[]>(
        `SELECT u.username
         FROM pattern_shares ps
         INNER JOIN users u ON u.id = ps.user_id
         WHERE ps.pattern_id = ?
         ORDER BY u.username ASC`,
        [patternId]
      );
      await conn.commit();
      return shareRows.map((r) => String(r.username));
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  } catch (err) {
    wrapDbError(err, 'updatePatternMetadata');
  }
}

export async function updatePatternGridContent(
  patternId: string,
  nextName: string,
  fileBuf: Buffer,
  gridDataJson: string,
  nextIsPublic: boolean | undefined,
  updatedAt: number
): Promise<void> {
  try {
    const db = await getPool();
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      if (typeof nextIsPublic === 'boolean') {
        await conn.execute(
          `UPDATE patterns
           SET name = ?, grid_data_json = ?, is_public = ?, updated_at = ?
           WHERE id = ?`,
          [nextName, gridDataJson, nextIsPublic ? 1 : 0, updatedAt, patternId]
        );
      } else {
        await conn.execute(
          `UPDATE patterns
           SET name = ?, grid_data_json = ?, updated_at = ?
           WHERE id = ?`,
          [nextName, gridDataJson, updatedAt, patternId]
        );
      }
      await conn.execute(
        `INSERT INTO pattern_files (pattern_id, file_data)
         VALUES (?, ?)
         ON DUPLICATE KEY UPDATE file_data = VALUES(file_data)`,
        [patternId, fileBuf]
      );
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  } catch (err) {
    wrapDbError(err, 'updatePatternGridContent');
  }
}

export async function updatePatternThumbnail(
  patternId: string,
  thumbnailDataUrl: string | null,
  updatedAt: number
): Promise<void> {
  try {
    const db = await getPool();
    await db.execute(
      `UPDATE patterns SET thumbnail_data_url = ?, updated_at = ? WHERE id = ?`,
      [thumbnailDataUrl, updatedAt, patternId]
    );
  } catch (err) {
    wrapDbError(err, 'updatePatternThumbnail');
  }
}

export async function deleteOrLeavePattern(
  patternId: string,
  userId: string,
  isOwner: boolean
): Promise<void> {
  try {
    const db = await getPool();
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      if (isOwner) {
        await conn.execute(
          `UPDATE users SET last_active_pattern_id = NULL WHERE last_active_pattern_id = ?`,
          [patternId]
        );
        // ON DELETE CASCADE cleans up pattern_files, pattern_shares, and user_pattern_states
        await conn.execute(`DELETE FROM patterns WHERE id = ?`, [patternId]);
      } else {
        await conn.execute(
          `DELETE FROM pattern_shares WHERE pattern_id = ? AND user_id = ?`,
          [patternId, userId]
        );
        await conn.execute(
          `DELETE FROM user_pattern_states WHERE pattern_id = ? AND user_id = ?`,
          [patternId, userId]
        );
        await conn.execute(
          `UPDATE users SET last_active_pattern_id = NULL WHERE id = ? AND last_active_pattern_id = ?`,
          [userId, patternId]
        );
      }
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  } catch (err) {
    wrapDbError(err, 'deleteOrLeavePattern');
  }
}

export async function updatePatternFileBinary(
  patternId: string,
  sourceType: PatternSourceType,
  mimeType: string,
  pageCount: number,
  fileBuf: Buffer,
  clearGridData: boolean,
  thumbnailDataUrl: string | null | undefined,
  updatedAt: number
): Promise<void> {
  try {
    const db = await getPool();
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      if (thumbnailDataUrl !== undefined) {
        await conn.execute(
          `UPDATE patterns
           SET source_type = ?, mime_type = ?, page_count = ?, grid_data_json = ${
             clearGridData ? 'NULL' : 'grid_data_json'
           }, thumbnail_data_url = ?, updated_at = ?
           WHERE id = ?`,
          [sourceType, mimeType, pageCount, thumbnailDataUrl, updatedAt, patternId]
        );
      } else {
        await conn.execute(
          `UPDATE patterns
           SET source_type = ?, mime_type = ?, page_count = ?, grid_data_json = ${
             clearGridData ? 'NULL' : 'grid_data_json'
           }, updated_at = ?
           WHERE id = ?`,
          [sourceType, mimeType, pageCount, updatedAt, patternId]
        );
      }
      await conn.execute(
        `INSERT INTO pattern_files (pattern_id, file_data)
         VALUES (?, ?)
         ON DUPLICATE KEY UPDATE file_data = VALUES(file_data)`,
        [patternId, fileBuf]
      );
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  } catch (err) {
    wrapDbError(err, 'updatePatternFileBinary');
  }
}

export async function listLibraryFolders(userId: string): Promise<LibraryFolder[]> {
  try {
    const db = await getPool();
    const [rows] = await db.execute<RowDataPacket[]>(
      `SELECT id, name, parent_id, created_at, updated_at
       FROM library_folders
       WHERE user_id = ?
       ORDER BY name ASC`,
      [userId]
    );
    return rows.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      parentId: row.parent_id ? String(row.parent_id) : null,
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
    }));
  } catch (err) {
    wrapDbError(err, 'listLibraryFolders');
  }
}

export async function createLibraryFolder(
  userId: string,
  folder: LibraryFolder
): Promise<'ok' | 'invalid_parent'> {
  try {
    const db = await getPool();
    if (folder.parentId) {
      const [parentRows] = await db.execute<RowDataPacket[]>(
        `SELECT id FROM library_folders WHERE id = ? AND user_id = ? LIMIT 1`,
        [folder.parentId, userId]
      );
      if (parentRows.length === 0) return 'invalid_parent';
    }
    await db.execute(
      `INSERT INTO library_folders (id, user_id, name, parent_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [folder.id, userId, folder.name, folder.parentId, folder.createdAt, folder.updatedAt]
    );
    return 'ok';
  } catch (err) {
    wrapDbError(err, 'createLibraryFolder');
  }
}

export async function updateLibraryFolder(
  folderId: string,
  userId: string,
  patch: { name?: string; parentId?: string | null },
  updatedAt: number
): Promise<'ok' | 'not_found' | 'invalid_parent' | 'cycle'> {
  try {
    const db = await getPool();
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [rows] = await conn.execute<RowDataPacket[]>(
        `SELECT id, name, parent_id FROM library_folders WHERE user_id = ? FOR UPDATE`,
        [userId]
      );
      const map = new Map<string, { name: string; parentId: string | null }>();
      for (const r of rows) {
        map.set(String(r.id), {
          name: String(r.name),
          parentId: r.parent_id ? String(r.parent_id) : null,
        });
      }
      const target = map.get(folderId);
      if (!target) {
        await conn.rollback();
        return 'not_found';
      }

      const nextName = patch.name !== undefined ? patch.name : target.name;
      const nextParentId = patch.parentId !== undefined ? patch.parentId : target.parentId;

      if (nextParentId !== null) {
        if (nextParentId === folderId) {
          await conn.rollback();
          return 'cycle';
        }
        if (!map.has(nextParentId)) {
          await conn.rollback();
          return 'invalid_parent';
        }
        let cursor: string | null = nextParentId;
        const visited = new Set<string>([folderId]);
        while (cursor) {
          if (visited.has(cursor)) {
            await conn.rollback();
            return 'cycle';
          }
          visited.add(cursor);
          cursor = map.get(cursor)?.parentId ?? null;
        }
      }

      await conn.execute(
        `UPDATE library_folders SET name = ?, parent_id = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
        [nextName, nextParentId, updatedAt, folderId, userId]
      );
      await conn.commit();
      return 'ok';
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  } catch (err) {
    wrapDbError(err, 'updateLibraryFolder');
  }
}

export async function deleteLibraryFolder(folderId: string, userId: string): Promise<boolean> {
  try {
    const db = await getPool();
    const [res] = await db.execute<ResultSetHeader>(
      `DELETE FROM library_folders WHERE id = ? AND user_id = ?`,
      [folderId, userId]
    );
    return res.affectedRows > 0;
  } catch (err) {
    wrapDbError(err, 'deleteLibraryFolder');
  }
}

export async function setUserPatternFolder(
  userId: string,
  patternId: string,
  folderId: string | null
): Promise<'ok' | 'invalid_folder'> {
  try {
    const db = await getPool();
    if (folderId === null) {
      await db.execute(
        `DELETE FROM user_pattern_folders WHERE user_id = ? AND pattern_id = ?`,
        [userId, patternId]
      );
      return 'ok';
    }
    const [folderRows] = await db.execute<RowDataPacket[]>(
      `SELECT id FROM library_folders WHERE id = ? AND user_id = ? LIMIT 1`,
      [folderId, userId]
    );
    if (folderRows.length === 0) return 'invalid_folder';

    await db.execute(
      `INSERT INTO user_pattern_folders (user_id, pattern_id, folder_id)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE folder_id = VALUES(folder_id)`,
      [userId, patternId, folderId]
    );
    return 'ok';
  } catch (err) {
    wrapDbError(err, 'setUserPatternFolder');
  }
}

function mapKnittingProjectRow(row: RowDataPacket): KnittingProject {
  const patternIds = parseJsonCol<string[]>(row.pattern_ids_json, []).filter(
    (id): id is string => typeof id === 'string' && id.length > 0
  );
  const pinnedPatternIds = parseJsonCol<string[]>(row.pinned_pattern_ids_json, []).filter(
    (id): id is string => typeof id === 'string' && id.length > 0
  );
  const rawStates = parseJsonCol<Record<string, ProjectPatternStateSnapshot>>(
    row.pattern_states_json,
    {}
  );
  const patternStates =
    rawStates && typeof rawStates === 'object' && !Array.isArray(rawStates) ? rawStates : {};

  return {
    id: String(row.id),
    name: String(row.name),
    patternIds,
    activePatternId: row.active_pattern_id ? String(row.active_pattern_id) : null,
    pinnedPatternIds,
    patternStates,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

export async function listKnittingProjects(ownerId: string): Promise<KnittingProject[]> {
  try {
    const db = await getPool();
    const [rows] = await db.execute<RowDataPacket[]>(
      `SELECT id, name, pattern_ids_json, active_pattern_id, pinned_pattern_ids_json, pattern_states_json, created_at, updated_at
       FROM knitting_projects
       WHERE owner_id = ?
       ORDER BY updated_at DESC`,
      [ownerId]
    );
    return rows.map(mapKnittingProjectRow);
  } catch (err) {
    wrapDbError(err, 'listKnittingProjects');
  }
}

export async function getKnittingProjectById(
  projectId: string,
  ownerId: string
): Promise<KnittingProject | null> {
  try {
    const db = await getPool();
    const [rows] = await db.execute<RowDataPacket[]>(
      `SELECT id, name, pattern_ids_json, active_pattern_id, pinned_pattern_ids_json, pattern_states_json, created_at, updated_at
       FROM knitting_projects
       WHERE id = ? AND owner_id = ?
       LIMIT 1`,
      [projectId, ownerId]
    );
    return rows.length > 0 ? mapKnittingProjectRow(rows[0]) : null;
  } catch (err) {
    wrapDbError(err, 'getKnittingProjectById');
  }
}

export async function createKnittingProject(
  ownerId: string,
  project: KnittingProject
): Promise<void> {
  try {
    const db = await getPool();
    await db.execute(
      `INSERT INTO knitting_projects (
        id, owner_id, name, pattern_ids_json, active_pattern_id, pinned_pattern_ids_json, pattern_states_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        project.id,
        ownerId,
        project.name,
        JSON.stringify(project.patternIds),
        project.activePatternId,
        JSON.stringify(project.pinnedPatternIds),
        JSON.stringify(project.patternStates),
        project.createdAt,
        project.updatedAt,
      ]
    );
  } catch (err) {
    wrapDbError(err, 'createKnittingProject');
  }
}

export async function updateKnittingProjectMeta(
  projectId: string,
  ownerId: string,
  patch: {
    name?: string;
    patternIds?: string[];
    activePatternId?: string | null;
    pinnedPatternIds?: string[];
    patternStates?: Record<string, ProjectPatternStateSnapshot>;
  },
  updatedAt: number
): Promise<KnittingProject | null> {
  try {
    const db = await getPool();
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [rows] = await conn.execute<RowDataPacket[]>(
        `SELECT id, name, pattern_ids_json, active_pattern_id, pinned_pattern_ids_json, pattern_states_json, created_at, updated_at
         FROM knitting_projects
         WHERE id = ? AND owner_id = ?
         FOR UPDATE`,
        [projectId, ownerId]
      );
      if (rows.length === 0) {
        await conn.rollback();
        return null;
      }
      const existing = mapKnittingProjectRow(rows[0]);
      const next: KnittingProject = {
        ...existing,
        name: patch.name !== undefined ? patch.name : existing.name,
        patternIds: patch.patternIds !== undefined ? patch.patternIds : existing.patternIds,
        activePatternId:
          patch.activePatternId !== undefined ? patch.activePatternId : existing.activePatternId,
        pinnedPatternIds:
          patch.pinnedPatternIds !== undefined ? patch.pinnedPatternIds : existing.pinnedPatternIds,
        patternStates:
          patch.patternStates !== undefined ? patch.patternStates : existing.patternStates,
        updatedAt,
      };
      await conn.execute(
        `UPDATE knitting_projects
         SET name = ?, pattern_ids_json = ?, active_pattern_id = ?, pinned_pattern_ids_json = ?, pattern_states_json = ?, updated_at = ?
         WHERE id = ? AND owner_id = ?`,
        [
          next.name,
          JSON.stringify(next.patternIds),
          next.activePatternId,
          JSON.stringify(next.pinnedPatternIds),
          JSON.stringify(next.patternStates),
          next.updatedAt,
          projectId,
          ownerId,
        ]
      );
      await conn.commit();
      return next;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  } catch (err) {
    wrapDbError(err, 'updateKnittingProjectMeta');
  }
}

export async function saveProjectPatternState(
  projectId: string,
  ownerId: string,
  patternId: string,
  snapshot: ProjectPatternStateSnapshot,
  updatedAt: number
): Promise<boolean> {
  try {
    const db = await getPool();
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [rows] = await conn.execute<RowDataPacket[]>(
        `SELECT id, pattern_ids_json, pattern_states_json
         FROM knitting_projects
         WHERE id = ? AND owner_id = ?
         FOR UPDATE`,
        [projectId, ownerId]
      );
      if (rows.length === 0) {
        await conn.rollback();
        return false;
      }
      const patternIds = parseJsonCol<string[]>(rows[0].pattern_ids_json, []).filter(
        (id): id is string => typeof id === 'string' && id.length > 0
      );
      if (!patternIds.includes(patternId)) {
        patternIds.push(patternId);
      }
      const states = parseJsonCol<Record<string, ProjectPatternStateSnapshot>>(
        rows[0].pattern_states_json,
        {}
      );
      states[patternId] = snapshot;

      await conn.execute(
        `UPDATE knitting_projects
         SET pattern_ids_json = ?, active_pattern_id = ?, pattern_states_json = ?, updated_at = ?
         WHERE id = ? AND owner_id = ?`,
        [
          JSON.stringify(patternIds),
          patternId,
          JSON.stringify(states),
          updatedAt,
          projectId,
          ownerId,
        ]
      );
      await conn.execute(
        `UPDATE users SET last_active_project_id = ?, last_active_pattern_id = ? WHERE id = ?`,
        [projectId, patternId, ownerId]
      );
      await conn.commit();
      return true;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  } catch (err) {
    wrapDbError(err, 'saveProjectPatternState');
  }
}

export async function deleteKnittingProject(projectId: string, ownerId: string): Promise<boolean> {
  try {
    const db = await getPool();
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [res] = await conn.execute<ResultSetHeader>(
        `DELETE FROM knitting_projects WHERE id = ? AND owner_id = ?`,
        [projectId, ownerId]
      );
      if (res.affectedRows > 0) {
        await conn.execute(
          `UPDATE users SET last_active_project_id = NULL WHERE id = ? AND last_active_project_id = ?`,
          [ownerId, projectId]
        );
      }
      await conn.commit();
      return res.affectedRows > 0;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  } catch (err) {
    wrapDbError(err, 'deleteKnittingProject');
  }
}
