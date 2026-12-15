const fs = require('fs');
const path = require('path');
const {
  sequelize,
  Sequelize,
  User,
  Category,
  CategoryPackage,
  CategoryFormField,
  Event,
  EventDate,
  EventSlot,
  BlockedDate,
  Booking,
  Payment,
  Setting,
} = require('../models');

/**
 * Models ordered by foreign-key dependency so parent tables are always
 * created or inspected before child tables.
 */
const ORDERED_MODELS = [
  User,
  Category,
  CategoryPackage,
  CategoryFormField,
  Event,
  EventDate,
  EventSlot,
  BlockedDate,
  Booking,
  Payment,
  Setting,
];

const MIGRATIONS_DIR = path.join(__dirname, '../../migrations');

let schemaReadyPromise = null;
let lastSyncSummary = null;

/**
 * Normalize Sequelize DataType SQL or PostgreSQL describeTable type string
 * into a canonical lowercase representation for safe equality checks.
 */
function normalizePgType(rawType) {
  if (!rawType) return '';
  let t = String(rawType).trim().toLowerCase();

  // Strip collation or timezone noise spacing
  t = t.replace(/\s+/g, ' ');

  if (t === 'user-defined' || t.startsWith('enum')) {
    return 'enum';
  }
  if (t.startsWith('character varying')) {
    t = t.replace('character varying', 'varchar');
  }
  if (t === 'varchar(255)') {
    t = 'varchar';
  }
  if (t === 'timestamp with time zone' || t === 'timestamptz') {
    return 'timestamptz';
  }
  if (t === 'timestamp without time zone' || t === 'timestamp') {
    return 'timestamp';
  }
  if (t.startsWith('time without time zone') || t.startsWith('time with time zone') || t === 'time') {
    return 'time';
  }
  if (t === 'int4' || t === 'integer' || t === 'serial') {
    return 'integer';
  }
  if (t === 'int8' || t === 'bigint' || t === 'bigserial') {
    return 'bigint';
  }
  if (t === 'int2' || t === 'smallint') {
    return 'smallint';
  }
  if (t === 'bool' || t === 'boolean') {
    return 'boolean';
  }
  if (t.startsWith('decimal')) {
    t = t.replace(/^decimal/, 'numeric');
  }
  // Remove spaces inside precision like numeric(12, 2) -> numeric(12,2)
  t = t.replace(/\(\s*(\d+)\s*,\s*(\d+)\s*\)/g, '($1,$2)');
  if (t === 'dateonly') {
    return 'date';
  }
  return t;
}

/**
 * Resolve canonical type string from a Sequelize model attribute definition.
 */
function getModelAttrType(attr) {
  if (!attr || !attr.type) return '';
  const key = attr.type.key || '';
  if (key === 'ENUM') return 'enum';
  if (key === 'DATEONLY') return 'date';
  if (key === 'DATE') return 'timestamptz';
  if (key === 'TIME') return 'time';
  if (key === 'JSONB') return 'jsonb';
  if (key === 'JSON') return 'json';
  try {
    return normalizePgType(attr.type.toSql());
  } catch {
    return normalizePgType(String(attr.type));
  }
}

/**
 * Determine whether a Sequelize model attribute and a PG describeTable column match.
 */
function typesMatch(modelAttr, dbColumn) {
  const modelType = getModelAttrType(modelAttr);
  const dbType = normalizePgType(dbColumn?.type);

  if (!modelType || !dbType) return true;
  if (modelType === dbType) return true;

  // PG describeTable sometimes omits numeric(p,s) precision and reports bare "numeric"
  if (dbType === 'numeric' && modelType.startsWith('numeric(')) {
    return true;
  }
  if (modelType === 'numeric' && dbType.startsWith('numeric(')) {
    return true;
  }
  // PG describeTable may omit (255) on varchar
  if (dbType === 'varchar' && modelType.startsWith('varchar(')) {
    return dbType === 'varchar' && modelType === 'varchar';
  }
  return false;
}

function getTableName(model) {
  const tn = model.getTableName();
  return typeof tn === 'string' ? tn : tn.tableName;
}

async function listExistingTables(queryInterface) {
  const rawTables = await queryInterface.showAllTables();
  return rawTables.map((t) => {
    if (typeof t === 'string') return t;
    return t.tableName || t.TABLE_NAME || String(t);
  });
}

async function safeRowCount(tableName) {
  try {
    const quoted = sequelize.getQueryInterface().quoteIdentifier(tableName);
    const [rows] = await sequelize.query(`SELECT COUNT(*)::int AS cnt FROM ${quoted}`);
    return rows?.[0]?.cnt ?? 0;
  } catch {
    return null;
  }
}

function listMigrationFiles() {
  if (!fs.existsSync(MIGRATIONS_DIR)) return [];
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.js'))
    .sort();
}

async function getMigrationState(queryInterface, existingTables) {
  const files = listMigrationFiles();
  let applied = [];

  if (existingTables.includes('SequelizeMeta')) {
    try {
      const [rows] = await sequelize.query('SELECT name FROM "SequelizeMeta" ORDER BY name ASC');
      applied = rows.map((r) => r.name);
    } catch {
      applied = [];
    }
  }

  const appliedSet = new Set(applied);
  const pending = files.filter((f) => !appliedSet.has(f));
  return { files, applied, pending };
}

/**
 * Ensure SequelizeMeta table exists and record a migration filename if absent.
 */
async function ensureSequelizeMetaAndRecord(queryInterface, migrationName, existingTables) {
  if (!existingTables.includes('SequelizeMeta')) {
    await queryInterface.createTable('SequelizeMeta', {
      name: {
        type: Sequelize.STRING(255),
        allowNull: false,
        unique: true,
        primaryKey: true,
      },
    });
    existingTables.push('SequelizeMeta');
  }
  await sequelize.query(
    'INSERT INTO "SequelizeMeta" ("name") VALUES (:name) ON CONFLICT ("name") DO NOTHING',
    { replacements: { name: migrationName } }
  );
}

/**
 * Inspect all Sequelize models and pending migrations without modifying the DB.
 */
async function inspectSchema() {
  const queryInterface = sequelize.getQueryInterface();
  const existingTables = await listExistingTables(queryInterface);
  const tableSet = new Set(existingTables);

  const models = [];
  let missingTables = 0;
  let missingColumnsTotal = 0;
  let typeDriftTotal = 0;

  for (const model of ORDERED_MODELS) {
    const tableName = getTableName(model);
    const exists = tableSet.has(tableName);

    if (!exists) {
      missingTables += 1;
      const modelCols = Object.values(model.rawAttributes).map((a) => a.field || a.fieldName);
      missingColumnsTotal += modelCols.length;
      models.push({
        model: model.name,
        table: tableName,
        status: 'missing_table',
        row_count: 0,
        expected_columns: modelCols.length,
        existing_columns: 0,
        missing_columns: modelCols,
        type_mismatches: [],
      });
      continue;
    }

    const dbCols = await queryInterface.describeTable(tableName);
    const missingCols = [];
    const typeMismatches = [];

    for (const [attrName, attr] of Object.entries(model.rawAttributes)) {
      const colName = attr.field || attrName;
      const dbCol = dbCols[colName];
      if (!dbCol) {
        missingCols.push(colName);
      } else if (!attr.primaryKey && !typesMatch(attr, dbCol)) {
        const expectedType = getModelAttrType(attr);
        const actualType = normalizePgType(dbCol.type);
        if (expectedType !== 'enum' && actualType !== 'enum') {
          typeMismatches.push({
            column: colName,
            expected: expectedType,
            actual: actualType,
          });
        }
      }
    }

    missingColumnsTotal += missingCols.length;
    typeDriftTotal += typeMismatches.length;

    const rowCount = await safeRowCount(tableName);
    let status = 'synced';
    if (missingCols.length > 0 || typeMismatches.length > 0) {
      status = 'needs_sync';
    }

    models.push({
      model: model.name,
      table: tableName,
      status,
      row_count: rowCount,
      expected_columns: Object.keys(model.rawAttributes).length,
      existing_columns: Object.keys(dbCols).length,
      missing_columns: missingCols,
      type_mismatches: typeMismatches,
    });
  }

  const migrations = await getMigrationState(queryInterface, existingTables);

  return {
    in_sync: missingTables === 0 && missingColumnsTotal === 0 && typeDriftTotal === 0,
    summary: {
      total_models: ORDERED_MODELS.length,
      synced_models: models.filter((m) => m.status === 'synced').length,
      missing_tables: missingTables,
      missing_columns: missingColumnsTotal,
      type_mismatches: typeDriftTotal,
      pending_migrations: migrations.pending.length,
      applied_migrations: migrations.applied.length,
    },
    models,
    migrations,
    last_sync: lastSyncSummary,
  };
}

/**
 * Build a safe column definition for addColumn / changeColumn.
 */
function buildColumnDef(attr) {
  const def = {
    type: attr.type,
    allowNull: attr.allowNull !== undefined ? attr.allowNull : true,
  };

  if (attr.defaultValue !== undefined) {
    def.defaultValue = attr.defaultValue;
  } else if (def.allowNull === false) {
    // Prevent NOT NULL violation when adding a column to a non-empty existing table
    def.allowNull = true;
  }

  if (attr.references) {
    def.references = attr.references;
  }
  if (attr.onDelete) {
    def.onDelete = attr.onDelete;
  }
  if (attr.onUpdate) {
    def.onUpdate = attr.onUpdate;
  }

  return def;
}

/**
 * Non-destructive schema synchronization across all Sequelize models and pending migrations:
 * - Creates missing tables
 * - Adds missing columns without touching existing data
 * - Safely aligns compatible column types; skips or logs warnings on incompatible casts
 * - Marks/runs pending migrations cleanly so SequelizeMeta stays in sync
 */
async function syncModels({ runMigrations = true } = {}) {
  const queryInterface = sequelize.getQueryInterface();
  const existingTables = await listExistingTables(queryInterface);
  const tableSet = new Set(existingTables);

  const logs = [];
  const counts = {
    tables_created: 0,
    columns_added: 0,
    columns_updated: 0,
    indexes_added: 0,
    migrations_recorded: 0,
    skipped: 0,
    warnings: 0,
  };

  // Step 1: Sync all models in dependency order (non-destructive)
  for (const model of ORDERED_MODELS) {
    const tableName = getTableName(model);

    if (!tableSet.has(tableName)) {
      await model.sync({ force: false, alter: false });
      tableSet.add(tableName);
      existingTables.push(tableName);
      counts.tables_created += 1;
      logs.push({
        level: 'success',
        action: 'CREATED',
        target: tableName,
        detail: `Tabel ${tableName} berhasil dibuat beserta indeksnya.`,
      });
      continue;
    }

    const dbCols = await queryInterface.describeTable(tableName);

    for (const [attrName, attr] of Object.entries(model.rawAttributes)) {
      const colName = attr.field || attrName;
      const existingCol = dbCols[colName];

      if (!existingCol) {
        try {
          const colDef = buildColumnDef(attr);
          await queryInterface.addColumn(tableName, colName, colDef);
          counts.columns_added += 1;
          logs.push({
            level: 'success',
            action: 'ADDED',
            target: `${tableName}.${colName}`,
            detail: `Kolom baru (${getModelAttrType(attr)}) ditambahkan.`,
          });
        } catch (err) {
          counts.warnings += 1;
          logs.push({
            level: 'warning',
            action: 'WARNING',
            target: `${tableName}.${colName}`,
            detail: `Gagal menambah kolom: ${err.message}`,
          });
        }
        continue;
      }

      if (attr.primaryKey || typesMatch(attr, existingCol)) {
        counts.skipped += 1;
        continue;
      }

      const expectedType = getModelAttrType(attr);
      const actualType = normalizePgType(existingCol.type);
      if (expectedType === 'enum' || actualType === 'enum') {
        counts.skipped += 1;
        continue;
      }

      try {
        await queryInterface.changeColumn(tableName, colName, {
          type: attr.type,
          allowNull: attr.allowNull !== undefined ? attr.allowNull : true,
          ...(attr.defaultValue !== undefined ? { defaultValue: attr.defaultValue } : {}),
        });
        counts.columns_updated += 1;
        logs.push({
          level: 'info',
          action: 'UPDATED',
          target: `${tableName}.${colName}`,
          detail: `Tipe data disesuaikan dari ${actualType} -> ${expectedType}.`,
        });
      } catch (err) {
        counts.warnings += 1;
        logs.push({
          level: 'warning',
          action: 'WARNING',
          target: `${tableName}.${colName}`,
          detail: `Perubahan tipe (${actualType} -> ${expectedType}) dilewati demi menjaga data: ${err.message}`,
        });
      }
    }

    // Ensure missing model indexes exist
    if (Array.isArray(model.options?.indexes) && model.options.indexes.length > 0) {
      let existingIdxNames = new Set();
      try {
        const idxList = await queryInterface.showIndex(tableName);
        existingIdxNames = new Set(idxList.map((idx) => idx.name));
      } catch {
        existingIdxNames = new Set();
      }

      for (const idx of model.options.indexes) {
        if (idx.name && existingIdxNames.has(idx.name)) {
          continue;
        }
        try {
          await queryInterface.addIndex(tableName, idx.fields, {
            name: idx.name,
            unique: Boolean(idx.unique),
            where: idx.where,
          });
          counts.indexes_added += 1;
          logs.push({
            level: 'success',
            action: 'ADDED',
            target: `${tableName}.${idx.name || idx.fields.join('_')}`,
            detail: 'Index yang belum ada berhasil ditambahkan.',
          });
        } catch (err) {
          // Ignore duplicate index errors silently
          if (!String(err.message).toLowerCase().includes('already exists')) {
            counts.warnings += 1;
            logs.push({
              level: 'warning',
              action: 'WARNING',
              target: `${tableName}.${idx.name || 'index'}`,
              detail: `Penambahan index dilewati: ${err.message}`,
            });
          }
        }
      }
    }

    logs.push({
      level: 'muted',
      action: 'SYNCED',
      target: tableName,
      detail: `Tabel ${tableName} terverifikasi.`,
    });
  }

  // Step 2: Run / reconcile pending Sequelize migrations cleanly
  if (runMigrations) {
    const migrationState = await getMigrationState(queryInterface, existingTables);
    for (const file of migrationState.pending) {
      const fullPath = path.join(MIGRATIONS_DIR, file);
      try {
        const migration = require(fullPath);
        if (typeof migration.up === 'function') {
          await migration.up(queryInterface, Sequelize);
        }
        await ensureSequelizeMetaAndRecord(queryInterface, file, existingTables);
        counts.migrations_recorded += 1;
        logs.push({
          level: 'success',
          action: 'MIGRATED',
          target: file,
          detail: 'Migrasi dijalankan dan dicatat ke SequelizeMeta.',
        });
      } catch (err) {
        const msg = String(err.message || '');
        if (
          msg.toLowerCase().includes('already exists') ||
          msg.toLowerCase().includes('duplicate')
        ) {
          await ensureSequelizeMetaAndRecord(queryInterface, file, existingTables);
          counts.migrations_recorded += 1;
          logs.push({
            level: 'muted',
            action: 'SKIPPED',
            target: file,
            detail: 'Skema sudah sesuai; migrasi ditandai selesai di SequelizeMeta.',
          });
        } else {
          counts.warnings += 1;
          logs.push({
            level: 'warning',
            action: 'WARNING',
            target: file,
            detail: `Migrasi dilewati tanpa menghapus data: ${msg}`,
          });
        }
      }
    }
  }

  lastSyncSummary = {
    ran_at: new Date().toISOString(),
    counts,
  };

  return {
    ...lastSyncSummary,
    logs,
    status: await inspectSchema(),
  };
}

/**
 * Cold-start auto-sync guard. Ensures all models/columns exist before serving
 * API requests so schema additions never crash the app if CLI migrate wasn't run.
 */
async function ensureSchemaReady() {
  const env = require('../config/env');
  if (!env.autoSyncSchema) {
    return { skipped: true, reason: 'AUTO_SYNC_SCHEMA=false' };
  }

  if (!schemaReadyPromise) {
    schemaReadyPromise = syncModels({ runMigrations: true }).catch((err) => {
      // Allow retry on subsequent request if transient DB error occurred
      schemaReadyPromise = null;
      console.error('[AUTO-SYNC] Gagal sinkronisasi skema:', err.message);
      throw err;
    });
  }

  return schemaReadyPromise;
}

module.exports = {
  ORDERED_MODELS,
  normalizePgType,
  inspectSchema,
  syncModels,
  ensureSchemaReady,
};
