'use strict';
/**
 * In-memory Google Apps Script Mock Environment (Section 13)
 * Supports SpreadsheetApp, CacheService (TTL), PropertiesService, LockService,
 * Utilities (HMAC-SHA256, MD5, base64, formatDate, UUID, Blob), ContentService,
 * HtmlService, Session, DriveApp (with read counter for T53 & backup pruning for T54),
 * ScriptApp triggers, and a controllable fake Date clock.
 */
const crypto = require('node:crypto');

function createMockEnv(initialMs = Date.UTC(2026, 9, 10, 10, 0, 0)) {
  let nowMs = initialMs;
  const RealDate = Date;

  class FakeDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(nowMs);
      else super(...args);
    }
    static now() { return nowMs; }
  }

  const clock = {
    get: () => nowMs,
    set: ms => { nowMs = ms; },
    add: ms => { nowMs += ms; }
  };

  // ---- Sheet mock (1-based rows/cols backed by 2D JS array)
  class MockRange {
    constructor(sheet, r, c, nr, nc) {
      this.sheet = sheet; this.r = r; this.c = c; this.nr = nr; this.nc = nc;
    }
    getValues() {
      const out = [];
      for (let i = 0; i < this.nr; i++) {
        const row = this.sheet._rows[this.r - 1 + i] || [];
        const line = [];
        for (let j = 0; j < this.nc; j++) {
          const v = row[this.c - 1 + j];
          line.push(v === undefined ? '' : v);
        }
        out.push(line);
      }
      return out;
    }
    getValue() { return this.getValues()[0][0]; }
    setValues(vals) {
      for (let i = 0; i < vals.length; i++) {
        const ri = this.r - 1 + i;
        while (this.sheet._rows.length <= ri) this.sheet._rows.push([]);
        for (let j = 0; j < vals[i].length; j++) {
          this.sheet._rows[ri][this.c - 1 + j] = vals[i][j];
        }
      }
      return this;
    }
    setValue(v) { return this.setValues([[v]]); }
    setNumberFormat() { return this; }
    setFontWeight() { return this; }
    setFontColor() { return this; }
    setBackground() { return this; }
  }

  class MockSheet {
    constructor(name) {
      this._name = name;
      this._rows = [];
      this._hidden = false;
    }
    getName() { return this._name; }
    getLastRow() { return this._rows.length; }
    getLastColumn() {
      let max = 0;
      for (const r of this._rows) if (r && r.length > max) max = r.length;
      return max;
    }
    getRange(r, c, nr = 1, nc = 1) { return new MockRange(this, r, c, nr, nc); }
    appendRow(arr) { this._rows.push(arr.slice()); return this; }
    deleteRow(r) { if (r >= 1 && r <= this._rows.length) this._rows.splice(r - 1, 1); }
    clear() { this._rows = []; }
    hideSheet() { this._hidden = true; }
    setRightToLeft() {}
    setFrozenRows() {}
  }

  const sheets = new Map();
  const ssId = 'mock-ss-' + crypto.randomUUID().slice(0, 8);
  const spreadsheet = {
    getId: () => ssId,
    getSheetByName: name => sheets.get(name) || null,
    insertSheet: name => {
      const sh = new MockSheet(name);
      sheets.set(name, sh);
      return sh;
    },
    getSheets: () => [...sheets.values()]
  };

  // ---- CacheService mock with TTL
  const cacheStore = new Map();
  const scriptCache = {
    get: k => {
      const e = cacheStore.get(k);
      if (!e) return null;
      if (e.exp <= nowMs) { cacheStore.delete(k); return null; }
      return e.v;
    },
    put: (k, v, sec = 600) => { cacheStore.set(k, { v: String(v), exp: nowMs + sec * 1000 }); },
    putAll: (obj, sec = 600) => { for (const [k, v] of Object.entries(obj)) scriptCache.put(k, v, sec); },
    remove: k => { cacheStore.delete(k); },
    removeAll: keys => { keys.forEach(k => cacheStore.delete(k)); },
    _dump: () => cacheStore
  };

  // ---- PropertiesService mock
  const propStore = new Map();
  const scriptProps = {
    getProperty: k => (propStore.has(k) ? propStore.get(k) : null),
    setProperty: (k, v) => { propStore.set(k, String(v)); },
    deleteProperty: k => { propStore.delete(k); },
    getProperties: () => Object.fromEntries(propStore.entries())
  };

  // ---- LockService mock
  let lockBusy = false;
  const lockObj = {
    tryLock: () => !lockBusy,
    releaseLock: () => {}
  };

  // ---- DriveApp mock with private files, folders, backup copies & read counter (T51, T53, T54)
  const driveFiles = new Map();
  const driveFolders = new Map();
  const driveStats = { reads: 0, writes: 0 };

  class MockBlob {
    constructor(bytes, mime, name) {
      this._bytes = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
      this._mime = mime || 'application/octet-stream';
      this._name = name || 'file';
    }
    getBytes() { return Array.from(this._bytes); }
    getContentType() { return this._mime; }
    getName() { return this._name; }
  }

  class MockDriveFile {
    constructor(id, name, blob, folderId) {
      this._id = id; this._name = name; this._blob = blob; this._folderId = folderId;
      this._trashed = false; this._created = new FakeDate(); this._sharing = 'PRIVATE';
    }
    getId() { return this._id; }
    getName() { return this._name; }
    getBlob() { driveStats.reads++; return this._blob; }
    setSharing(acc) { this._sharing = acc; }
    setTrashed(v) { this._trashed = !!v; }
    isTrashed() { return this._trashed; }
    getDateCreated() { return this._created; }
    makeCopy(name, folder) {
      const fid = 'f_' + crypto.randomUUID().slice(0, 8);
      const copy = new MockDriveFile(fid, name, new MockBlob(Buffer.from('xlsx-backup'), 'application/vnd.google-apps.spreadsheet', name), folder.getId());
      driveFiles.set(fid, copy);
      folder._fileIds.push(fid);
      driveStats.writes++;
      return copy;
    }
  }

  class MockDriveFolder {
    constructor(id, name) {
      this._id = id; this._name = name; this._trashed = false; this._fileIds = []; this._sharing = 'PRIVATE';
    }
    getId() { return this._id; }
    getName() { return this._name; }
    isTrashed() { return this._trashed; }
    setSharing(acc) { this._sharing = acc; }
    createFile(blob) {
      const fid = 'f_' + crypto.randomUUID().slice(0, 8);
      const f = new MockDriveFile(fid, blob.getName(), blob, this._id);
      driveFiles.set(fid, f);
      this._fileIds.push(fid);
      driveStats.writes++;
      return f;
    }
    getFiles() {
      const arr = this._fileIds.map(id => driveFiles.get(id)).filter(Boolean);
      let idx = 0;
      return { hasNext: () => idx < arr.length, next: () => arr[idx++] };
    }
  }

  // Register the spreadsheet file itself in DriveApp for backupWorkbook()
  driveFiles.set(ssId, new MockDriveFile(ssId, 'IbnMasoudSheet', new MockBlob(Buffer.from('ss'), 'application/vnd.google-apps.spreadsheet', 'ss'), null));

  const DriveApp = {
    Access: { PRIVATE: 'PRIVATE' },
    Permission: { NONE: 'NONE' },
    createFolder: name => {
      const id = 'dir_' + crypto.randomUUID().slice(0, 8);
      const d = new MockDriveFolder(id, name);
      driveFolders.set(id, d);
      return d;
    },
    getFolderById: id => {
      const d = driveFolders.get(id);
      if (!d) throw new Error('Folder not found: ' + id);
      return d;
    },
    getFileById: id => {
      const f = driveFiles.get(id);
      if (!f) throw new Error('File not found: ' + id);
      return f;
    },
    _files: driveFiles,
    _folders: driveFolders,
    _stats: driveStats
  };

  // ---- ScriptApp triggers mock
  const triggers = [];
  const ScriptApp = {
    WeekDay: { FRIDAY: 'FRIDAY' },
    getProjectTriggers: () => triggers.slice(),
    deleteTrigger: t => { const i = triggers.indexOf(t); if (i >= 0) triggers.splice(i, 1); },
    newTrigger: fn => ({
      timeBased() { return this; },
      everyWeeks() { return this; },
      onWeekDay() { return this; },
      atHour() { return this; },
      create() { const t = { getHandlerFunction: () => fn }; triggers.push(t); return t; }
    }),
    _triggers: triggers
  };

  // ---- Utilities mock
  const Utilities = {
    DigestAlgorithm: { MD5: 'md5' },
    Charset: { UTF_8: 'utf8' },
    getUuid: () => crypto.randomUUID(),
    computeHmacSha256Signature: (data, key) => Array.from(crypto.createHmac('sha256', String(key)).update(String(data), 'utf8').digest()),
    computeDigest: (alg, data) => Array.from(crypto.createHash('md5').update(String(data), 'utf8').digest()),
    base64Encode: bytes => Buffer.from(bytes).toString('base64'),
    base64EncodeWebSafe: bytes => Buffer.from(bytes).toString('base64url'),
    base64Decode: str => Array.from(Buffer.from(String(str), 'base64')),
    newBlob: (bytes, mime, name) => new MockBlob(Buffer.from(bytes), mime, name),
    formatDate: (date, tz, fmt) => {
      const d = new RealDate(date.getTime());
      const pad = n => String(n).padStart(2, '0');
      if (fmt === 'yyyy-MM-dd') return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
      if (fmt === 'HHmm') return `${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}`;
      return d.toISOString();
    }
  };

  const ContentService = {
    MimeType: { JSON: 'application/json' },
    createTextOutput: txt => ({
      _txt: txt,
      setMimeType() { return this; },
      getContent() { return this._txt; }
    })
  };

  const HtmlService = {
    createHtmlOutputFromFile: name => ({
      _name: name,
      setTitle() { return this; },
      addMetaTag() { return this; }
    })
  };

  const context = {
    Date: FakeDate,
    console,
    Math, JSON, Object, Array, String, Number, Boolean, RegExp, Error, TypeError, RangeError, parseInt, parseFloat, isFinite, isNaN, encodeURIComponent, decodeURIComponent,
    SpreadsheetApp: {
      getActiveSpreadsheet: () => spreadsheet,
      getUi: () => ({ createMenu: () => ({ addItem() { return this; }, addToUi() {} }), alert() {}, prompt: () => ({ getSelectedButton: () => 'CANCEL' }), ButtonSet: { OK_CANCEL: 1 }, Button: { OK: 'OK' } })
    },
    CacheService: { getScriptCache: () => scriptCache },
    PropertiesService: { getScriptProperties: () => scriptProps },
    LockService: { getScriptLock: () => lockObj },
    Utilities,
    ContentService,
    HtmlService,
    Session: { getScriptTimeZone: () => 'Africa/Cairo' },
    DriveApp,
    ScriptApp
  };

  return {
    context,
    clock,
    spreadsheet,
    scriptCache,
    scriptProps,
    DriveApp,
    ScriptApp,
    setLockBusy: v => { lockBusy = v; }
  };
}

module.exports = { createMockEnv };
