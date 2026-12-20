import crypto from 'crypto';
import { query, one } from './db.js';

export const newId = () => crypto.randomUUID();

// ---------------------------------------------------------------------------
// Couche "records" : stockage générique des entités (équivalent des entities
// App) dans la table `records`, avec le JSON complet dans `data`.
// ---------------------------------------------------------------------------

function parseData(row) {
  if (!row) return null;
  let data = row.data;
  if (typeof data === 'string') {
    try { data = JSON.parse(data); } catch { data = {}; }
  }
  return {
    id: row.id,
    ...data,
    created_by_id: row.created_by_id || data.created_by_id || null,
    created_date: row.created_date,
    updated_date: row.updated_date,
  };
}

export async function listRecords(entity) {
  const rows = await query('SELECT * FROM records WHERE entity = ?', [entity]);
  return rows.map(parseData);
}

export async function getRecord(entity, id) {
  const row = await one('SELECT * FROM records WHERE entity = ? AND id = ?', [entity, id]);
  return parseData(row);
}

export async function createRecord(entity, data, createdById = null) {
  const id = newId();
  const { id: _id, created_by_id: _cb, created_date: _cd, updated_date: _ud, ...rest } = data || {};
  await query('INSERT INTO records (id, entity, data, created_by_id) VALUES (?, ?, ?, ?)', [
    id,
    entity,
    JSON.stringify(rest),
    createdById,
  ]);
  return getRecord(entity, id);
}

export async function updateRecord(entity, id, patch) {
  const existing = await getRecord(entity, id);
  if (!existing) return null;
  const { id: _id, created_by_id: _cb, created_date: _cd, updated_date: _ud, ...rest } = patch || {};
  const merged = { ...existing, ...rest };
  const { id: _i2, created_by_id: _c2, created_date: _c3, updated_date: _u2, ...data } = merged;
  await query('UPDATE records SET data = ? WHERE entity = ? AND id = ?', [
    JSON.stringify(data),
    entity,
    id,
  ]);
  return getRecord(entity, id);
}

export async function deleteRecord(entity, id) {
  await query('DELETE FROM records WHERE entity = ? AND id = ?', [entity, id]);
}

// ---------------------------------------------------------------------------
// Moteur de requête : filter / sort / limit / skip / distinct
// ---------------------------------------------------------------------------

function matchCondition(value, condition) {
  if (condition === null || condition === undefined) return value === condition;
  if (typeof condition === 'object' && !Array.isArray(condition)) {
    return Object.entries(condition).every(([op, operand]) => {
      if (op === '$options') return true; // modificateur du $regex voisin
      switch (op) {
        case '$in': return Array.isArray(operand) && operand.includes(value);
        case '$ne': return value !== operand;
        case '$gt': return value > operand;
        case '$gte': return value >= operand;
        case '$lt': return value < operand;
        case '$lte': return value <= operand;
        case '$regex': {
          const flags = condition.$options === 'i' ? 'i' : '';
          try { return new RegExp(operand, flags).test(String(value ?? '')); }
          catch { return false; }
        }
        case '$exists': return (value !== undefined && value !== null) === !!operand;
        default: return false;
      }
    });
  }
  return value === condition;
}

function matches(record, filter) {
  if (!filter || typeof filter !== 'object') return true;
  return Object.entries(filter).every(([key, condition]) => {
    if (key === '$or') return Array.isArray(condition) && condition.some((f) => matches(record, f));
    if (key === '$and') return Array.isArray(condition) && condition.every((f) => matches(record, f));
    return matchCondition(record[key], condition);
  });
}

export function queryRecords(records, { filter = {}, sort, limit, skip = 0, distinct } = {}) {
  let items = records.filter((r) => matches(r, filter));

  if (distinct) {
    const values = [...new Set(items.map((r) => r[distinct]).filter((v) => v !== undefined && v !== null && v !== ''))];
    return { items: values.sort((a, b) => String(a).localeCompare(String(b))) };
  }

  if (sort) {
    const desc = String(sort).startsWith('-');
    const field = desc ? String(sort).slice(1) : String(sort);
    items = [...items].sort((a, b) => {
      const av = a[field];
      const bv = b[field];
      if (av === bv) return 0;
      const cmp = av > bv ? 1 : -1;
      return desc ? -cmp : cmp;
    });
  }

  const total = items.length;
  if (skip) items = items.slice(skip);
  if (limit !== undefined && limit !== null) items = items.slice(0, Number(limit));
  return { items, total };
}

// ---------------------------------------------------------------------------
// Moteur SQL : traduit le DSL filter/sort/limit/skip/distinct en requêtes sur
// la table `records` (champs JSON via JSON_EXTRACT) au lieu de charger toute
// la table en mémoire. Utilisé par scopedQuery et les appels internes.
// ---------------------------------------------------------------------------

// Champs stockés en colonnes (et non dans le JSON `data`).
const COLUMN_FIELDS = new Set(['id', 'created_by_id', 'created_date', 'updated_date']);

function jsonPathFor(key) {
  const safe = String(key).replace(/["'\\\x00-\x1f]/g, '');
  return `$."${safe}"`;
}

function fieldSql(key) {
  if (COLUMN_FIELDS.has(key)) {
    return { expr: key, path: null, json: null };
  }
  const path = jsonPathFor(key);
  return {
    expr: `JSON_UNQUOTE(JSON_EXTRACT(data, '${path}'))`,
    path,
    json: `JSON_EXTRACT(data, '${path}')`,
  };
}

// Traduit une condition de champ ({champ: condition}) en SQL.
function conditionSql(field, condition, params) {
  const { expr, path, json } = fieldSql(field);

  if (condition === null || condition === undefined) {
    // JSON null et absent donnent tous deux NULL après JSON_UNQUOTE.
    return `${expr} IS NULL`;
  }
  if (Array.isArray(condition)) return '1 = 0'; // === entre tableaux : toujours faux en JS
  if (typeof condition !== 'object') {
    params.push(condition);
    return `${expr} = ?`;
  }

  const parts = [];
  for (const [op, operand] of Object.entries(condition)) {
    if (op === '$options') continue; // modificateur du $regex voisin
    switch (op) {
      case '$in': {
        const list = Array.isArray(operand) ? operand : [];
        if (list.length === 0) { parts.push('1 = 0'); break; }
        const marks = list.map(() => '?').join(', ');
        params.push(...list);
        parts.push(`${expr} IN (${marks})`);
        break;
      }
      case '$ne':
        params.push(operand);
        // undefined !== operand en JS : les champs absents matchent aussi.
        parts.push(`(${expr} != ? OR ${expr} IS NULL)`);
        break;
      case '$gt':
      case '$gte':
      case '$lt':
      case '$lte': {
        const sqlOp = { $gt: '>', $gte: '>=', $lt: '<', $lte: '<=' }[op];
        params.push(operand);
        // Colonnes DATETIME : comparaison native (le CAST DECIMAL serait faux).
        if (field === 'created_date' || field === 'updated_date') {
          parts.push(`${expr} ${sqlOp} ?`);
        } else {
          parts.push(`CAST(${expr} AS DECIMAL(20,6)) ${sqlOp} ?`);
        }
        break;
      }
      case '$regex': {
        const pattern = String(operand ?? '');
        // Même tolérance que l'ancien moteur JS : motif invalide → pas de match.
        try { new RegExp(pattern); } catch { parts.push('1 = 0'); break; }
        // REGEXP fonctionne sur MySQL 8 (ICU) et MariaDB (PCRE) ; le flag
        // inline (?i) force l'insensibilité à la casse quelle que soit la
        // collation (JSON_UNQUOTE renvoie du binaire sur MySQL).
        params.push(condition.$options === 'i' ? `(?i)${pattern}` : pattern);
        parts.push(`COALESCE(${expr}, '') REGEXP ?`);
        break;
      }
      case '$exists': {
        if (!path) {
          parts.push(operand ? `${expr} IS NOT NULL` : `${expr} IS NULL`);
        } else {
          const typeExpr = `JSON_TYPE(${json})`;
          parts.push(operand
            ? `(${typeExpr} IS NOT NULL AND ${typeExpr} <> 'NULL')`
            : `(${typeExpr} IS NULL OR ${typeExpr} = 'NULL')`);
        }
        break;
      }
      default:
        parts.push('1 = 0');
    }
  }
  return parts.length ? `(${parts.join(' AND ')})` : '1 = 1';
}

// Traduit un objet filter complet ({champ: cond, $or: [...], $and: [...]}) en SQL.
function matchesSql(filter, params) {
  if (!filter || typeof filter !== 'object' || Array.isArray(filter)) return '1 = 1';
  const parts = [];
  for (const [key, condition] of Object.entries(filter)) {
    if (key === '$or' || key === '$and') {
      const list = Array.isArray(condition) ? condition : [];
      const joiner = key === '$or' ? ' OR ' : ' AND ';
      // $or vide → faux, $and vide → vrai (sémantique Array.some/every).
      if (list.length === 0) { parts.push(key === '$or' ? '1 = 0' : '1 = 1'); continue; }
      const sub = list.map((f) => `(${matchesSql(f, params)})`).join(joiner);
      parts.push(`(${sub})`);
      continue;
    }
    parts.push(conditionSql(key, condition, params));
  }
  return parts.length ? `(${parts.join(' AND ')})` : '1 = 1';
}

function sortSql(sort) {
  if (!sort) return '';
  const desc = String(sort).startsWith('-');
  const field = desc ? String(sort).slice(1) : String(sort);
  const { expr, json, path } = fieldSql(field);
  const dir = desc ? 'DESC' : 'ASC';
  if (!path) return `ORDER BY ${expr} ${dir}`; // colonne
  // Tri sensible au type JSON : nombres en numérique, le reste en texte
  // (JSON_TYPE court-circuite : un champ homogène n'utilise qu'une clé).
  const isNum = `JSON_TYPE(${json}) IN ('INTEGER','UNSIGNED INTEGER','BIGINT','DOUBLE','DECIMAL')`;
  const numVal = `CAST(JSON_UNQUOTE(${json}) AS DECIMAL(20,6))`;
  return `ORDER BY CASE WHEN ${isNum} THEN ${numVal} END ${dir}, JSON_UNQUOTE(${json}) ${dir}`;
}

// Requête paginée côté SQL : filtre + tri + limit/skip + total.
export async function queryEntity(entity, { filter = {}, sort, limit, skip = 0, distinct } = {}) {
  const condParams = [];
  const cond = matchesSql(filter, condParams);
  const where = cond === '1 = 1' ? 'entity = ?' : `entity = ? AND ${cond}`;
  const baseParams = [entity, ...condParams];

  if (distinct) {
    // JSON_UNQUOTE : valeurs scalaires propres ('Alimentation', pas '"Alimentation"').
    const { expr } = fieldSql(distinct);
    const rows = await query(`SELECT DISTINCT ${expr} AS v FROM records WHERE ${where}`, baseParams);
    const items = rows
      .map((r) => r.v)
      .filter((v) => v !== null && v !== undefined && v !== '');
    items.sort((a, b) => String(a).localeCompare(String(b)));
    return { items };
  }

  // Borne haute : sans limite explicite côté client, un LIMIT énorme
  // renverrait la table entière (déni de service / scraping massif).
  const limitNum = limit === undefined || limit === null
    ? null
    : Math.min(Math.max(0, Math.floor(Number(limit)) || 0), 1000);
  const skipNum = Math.max(0, Math.floor(Number(skip)) || 0);

  let sql = `SELECT * FROM records WHERE ${where} ${sortSql(sort)}`;
  const params = [...baseParams];
  if (limitNum !== null) {
    sql += ' LIMIT ? OFFSET ?';
    params.push(limitNum, skipNum);
  } else if (skipNum > 0) {
    sql += ' LIMIT 18446744073709551615 OFFSET ?';
    params.push(skipNum);
  }

  const [rows, countRows] = await Promise.all([
    query(sql, params),
    query(`SELECT COUNT(*) AS n FROM records WHERE ${where}`, baseParams),
  ]);
  return { items: rows.map(parseData), total: Number(countRows[0]?.n || 0) };
}

// Liste interne non scopée (endpoints métier), avec filtre DSL.
export async function findRecords(entity, filter = {}) {
  return (await queryEntity(entity, { filter })).items;
}

// ---------------------------------------------------------------------------
// Règles d'accès (équivalent des "rls" des entities App)
// ---------------------------------------------------------------------------

export const ENTITIES = {
  Product:       { publicRead: true,  create: 'auth',      update: 'ownerOrAdmin', delete: 'ownerOrAdmin' },
  Category:      { publicRead: true,  create: 'admin',     update: 'admin',        delete: 'admin' },
  Order:         { read: 'orderScoped', create: 'admin',   update: 'admin',        delete: 'admin' },
  OrderItem:     { read: 'orderScoped', create: 'admin',   update: 'admin',        delete: 'admin' },
  ProductReview: { publicRead: true,  create: 'auth',      update: 'ownerOrAdmin', delete: 'ownerOrAdmin' },
  SupportMessage:{ read: 'ownOrAdmin', create: 'auth',     update: 'admin',        delete: 'admin' },
  Favorite:      { read: 'ownOrAdmin', create: 'auth',     update: 'ownerOrAdmin', delete: 'ownerOrAdmin' },
  Promo:         { read: 'ownOrAdmin', create: 'admin',     update: 'admin',        delete: 'admin' },
};

export const ENTITY_NAMES = [...Object.keys(ENTITIES), 'User'];

function isAdmin(user) {
  return user?.role === 'admin';
}

// Filtre additionnel imposé par la lecture (RLS read).
export function readScope(entity, user) {
  const cfg = ENTITIES[entity];
  if (!cfg) return null;
  if (cfg.publicRead) return {};
  if (!user) return { __deny: true };
  if (isAdmin(user)) return {};
  if (cfg.read === 'orderScoped') {
    return { $or: [{ vendor_id: user.id }, { client_id: user.id }] };
  }
  if (cfg.read === 'ownOrAdmin') {
    return { created_by_id: user.id };
  }
  return { __deny: true };
}

export function canCreate(entity, user) {
  const cfg = ENTITIES[entity];
  if (!cfg) return false;
  if (cfg.create === 'admin') return isAdmin(user);
  return !!user; // 'auth'
}

export function canWrite(entity, record, user, action) {
  const cfg = ENTITIES[entity];
  if (!cfg || !user) return false;
  if (isAdmin(user)) return true;
  if (cfg[action] === 'ownerOrAdmin') {
    return record?.created_by_id === user.id;
  }
  if (cfg[action] === 'admin') return false;
  return false;
}

export async function scopedQuery(entity, user, options) {
  const scope = readScope(entity, user);
  if (scope?.__deny) return { items: [], total: 0 };
  const base = scope && Object.keys(scope).length ? scope : {};
  const filter = options.filter || {};
  const merged = Object.keys(base).length
    ? (Object.keys(filter).length ? { $and: [base, filter] } : base)
    : filter;
  return queryEntity(entity, { ...options, filter: merged });
}
