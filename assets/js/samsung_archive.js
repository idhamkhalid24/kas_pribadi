/**
 * ============================================================================
 * SAMSUNG NOTE 20 HEADLESS ARCHIVE CLIENT SDK (v1.0)
 * ============================================================================
 * Dipakai bersama secara terisolasi oleh masing-masing aplikasi:
 * - Namespace `kas_pribadi`  -> data/kas_pribadi.db  (myxrvipyodadnldtomzs)
 * - Namespace `rocky_pusat`  -> data/rocky_pusat.db  (ismjupxoiywttkrekmfg)
 *
 * Fitur wajib:
 * 1. Auto-discover URL HTTPS Cloudflare Quick Tunnel terbaru dari Supabase
 *    (plus auto re-discover saat URL berganti & support override lokal).
 * 2. Offline Fallback Cache via IndexedDB (kapasitas besar) + localStorage.
 * 3. Merge tanpa duplikat by ID (bulan LOCKED dari Samsung + bulan aktif Live Supabase).
 * 4. Anti Double-Counting `opening_balances` untuk `kas_pribadi`.
 * 5. Pre-Reset Verification Gate (blokir Reset Supabase sebelum LOCKED & Count Match).
 * ============================================================================
 */
(function (globalScope) {
  'use strict';

  const DEFAULT_ARCHIVE_TOKEN = 'rockySamsungArchive2026Secret';
  const IDB_NAME = 'samsung_archive_cache_idb_v1';
  const IDB_STORE = 'kv';
  let idbPromise = null;

  function openCacheDb() {
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    if (idbPromise) return idbPromise;
    idbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
    return idbPromise;
  }

  async function idbGet(key) {
    const db = await openCacheDb();
    if (!db) {
      try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : null;
      } catch (_) {
        return null;
      }
    }
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(key);
        req.onsuccess = () => resolve(req.result === undefined ? null : req.result);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
  }

  async function idbSet(key, value) {
    const db = await openCacheDb();
    if (!db) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch (_) {}
      return;
    }
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch (_) {
        resolve();
      }
    });
  }

  function cleanArchiveRow(row) {
    if (!row || typeof row !== 'object') return row;
    const copy = { ...row };
    delete copy._archive_month_key;
    delete copy._archive_date_key;
    return copy;
  }

  function monthKeyFromDate(d) {
    const s = String(d || '').trim();
    return /^\d{4}-\d{2}/.test(s) ? s.slice(0, 7) : '';
  }

  function previousMonthKey(mk) {
    if (!/^\d{4}-\d{2}$/.test(String(mk || ''))) return '';
    const parts = mk.split('-').map(Number);
    const y = parts[0];
    const m = parts[1];
    return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  }

  class SamsungArchiveClient {
    constructor(opts = {}) {
      const ns = String(opts.namespace || '').trim();
      if (ns !== 'kas_pribadi' && ns !== 'rocky_pusat') {
        throw new Error(`Namespace Samsung Archive tidak valid: ${ns}`);
      }
      this.namespace = ns;
      this.supabaseUrl = String(opts.supabaseUrl || '').replace(/\/+$/, '');
      this.supabaseAnonKey = String(opts.supabaseAnonKey || '').trim();
      this.archiveToken = String(opts.archiveToken || DEFAULT_ARCHIVE_TOKEN).trim();
      this.timeoutMs = Number(opts.timeoutMs || 5000);
      this.adminSessionTokenGetter = typeof opts.adminSessionTokenGetter === 'function'
        ? opts.adminSessionTokenGetter
        : null;
      this.urlCacheKey = `samsung_archive_url_${this.namespace}_v1`;
      this.overrideKey = `samsung_archive_override_${this.namespace}_v1`;
      this.bundleCacheKey = `samsung_archive_bundle_${this.namespace}_v1`;
      this.lockedMonthsCacheKey = `samsung_archive_locked_${this.namespace}_v1`;
      this.lastStatus = { online: null, source: 'init', url: '', updatedAt: 0, error: '' };
      this.baseUrl = '';
      this._lockedMonthsSet = null;
      this._lockedMonthsFetchedAt = 0;
      try {
        this.baseUrl = localStorage.getItem(this.overrideKey)
          || localStorage.getItem('samsung_archive_override_url')
          || localStorage.getItem(this.urlCacheKey)
          || '';
        const savedLocked = JSON.parse(localStorage.getItem(this.lockedMonthsCacheKey) || 'null');
        if (Array.isArray(savedLocked)) {
          this._lockedMonthsSet = new Set(savedLocked);
        }
      } catch (_) {}
    }

    getOverrideUrl() {
      try {
        return String(
          localStorage.getItem(this.overrideKey)
          || localStorage.getItem('samsung_archive_override_url')
          || ''
        ).trim().replace(/\/+$/, '');
      } catch (_) {
        return '';
      }
    }

    setOverrideUrl(url) {
      const clean = String(url || '').trim().replace(/\/+$/, '');
      try {
        if (clean) localStorage.setItem(this.overrideKey, clean);
        else localStorage.removeItem(this.overrideKey);
      } catch (_) {}
      this.baseUrl = clean;
    }

    async discoverUrl(force = false) {
      const override = this.getOverrideUrl();
      if (override) {
        this.baseUrl = override;
        return this.baseUrl;
      }
      if (this.baseUrl && !force) return this.baseUrl;
      if (!this.supabaseUrl || !this.supabaseAnonKey) return this.baseUrl || '';

      let discovered = '';
      try {
        if (this.namespace === 'rocky_pusat') {
          const res = await fetch(
            `${this.supabaseUrl}/rest/v1/closings?id=eq.__samsung_archive_config&select=data`,
            {
              headers: {
                apikey: this.supabaseAnonKey,
                Authorization: `Bearer ${this.supabaseAnonKey}`,
              },
            }
          );
          if (res.ok) {
            const rows = await res.json();
            discovered = String(rows?.[0]?.data?.url || '').trim();
          }
        } else {
          const res = await fetch(
            `${this.supabaseUrl}/rest/v1/expense_categories?id=eq.99999991&owner_id=eq.__samsung_archive_cfg&select=name`,
            {
              headers: {
                apikey: this.supabaseAnonKey,
                Authorization: `Bearer ${this.supabaseAnonKey}`,
              },
            }
          );
          if (res.ok) {
            const rows = await res.json();
            discovered = String(rows?.[0]?.name || '').trim();
          }
        }
      } catch (_) {}

      if (/^https?:\/\//i.test(discovered)) {
        this.baseUrl = discovered.replace(/\/+$/, '');
        try { localStorage.setItem(this.urlCacheKey, this.baseUrl); } catch (_) {}
      }
      return this.baseUrl;
    }

    async request(path, options = {}, retried = false) {
      const base = await this.discoverUrl(false);
      if (!base) throw new Error('URL Server Samsung Note 20 belum ditemukan');

      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), options.timeoutMs || this.timeoutMs);
      try {
        const headers = { ...(options.headers || {}) };
        if (this.archiveToken) headers['X-Archive-Token'] = this.archiveToken;
        if (options.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
        if (this.adminSessionTokenGetter) {
          const admTok = String(this.adminSessionTokenGetter() || '').trim();
          if (admTok) headers['X-Admin-Session'] = admTok;
        }

        const res = await fetch(`${base}${path}`, {
          ...options,
          headers,
          signal: ctrl.signal,
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || data?.ok === false) {
          throw new Error(data?.error || `HTTP ${res.status}`);
        }
        this.lastStatus = {
          online: true,
          source: 'samsung_live',
          url: base,
          updatedAt: Date.now(),
          error: '',
        };
        return data;
      } catch (err) {
        if (!retried && !this.getOverrideUrl()) {
          const oldUrl = this.baseUrl;
          const nextUrl = await this.discoverUrl(true).catch(() => '');
          if (nextUrl && nextUrl !== oldUrl) {
            return this.request(path, options, true);
          }
        }
        this.lastStatus = {
          online: false,
          source: 'offline_cache',
          url: this.baseUrl || '',
          updatedAt: Date.now(),
          error: err?.name === 'AbortError' ? 'Timeout koneksi Samsung' : String(err?.message || err),
        };
        throw err;
      } finally {
        clearTimeout(timer);
      }
    }

    async fetchArchiveBundle({ lockedOnly = true, excludeActiveMonth = '', tables = [] } = {}) {
      const qs = new URLSearchParams();
      if (lockedOnly) qs.set('locked_only', '1');
      if (excludeActiveMonth) qs.set('exclude_month', excludeActiveMonth);
      if (Array.isArray(tables) && tables.length) qs.set('tables', tables.join(','));
      const cacheKey = `${this.bundleCacheKey}_${lockedOnly ? 'L' : 'A'}_${tables.join('_') || 'tx'}`;

      try {
        const res = await this.request(`/api/v1/${this.namespace}/archive-bundle?${qs.toString()}`, {
          timeoutMs: 9000,
        });
        const cleanTables = {};
        Object.entries(res.tables || {}).forEach(([tbl, rows]) => {
          cleanTables[tbl] = Array.isArray(rows) ? rows.map(cleanArchiveRow) : [];
        });
        const payload = {
          ok: true,
          namespace: this.namespace,
          locked_months: Array.isArray(res.locked_months) ? res.locked_months : [],
          counts: res.counts || {},
          tables: cleanTables,
          opening_balance_reconciliation: res.opening_balance_reconciliation || null,
          cached_at: Date.now(),
          fromOfflineCache: false,
          online: true,
        };
        await idbSet(cacheKey, payload);
        return payload;
      } catch (err) {
        const cached = await idbGet(cacheKey);
        if (cached && cached.tables) {
          return {
            ...cached,
            fromOfflineCache: true,
            online: false,
            offlineError: String(err?.message || err),
          };
        }
        return {
          ok: false,
          namespace: this.namespace,
          locked_months: [],
          counts: {},
          tables: {},
          fromOfflineCache: true,
          online: false,
          offlineError: String(err?.message || err),
        };
      }
    }

    async fetchRecords(tableName, opts = {}) {
      const qs = new URLSearchParams();
      if (opts.month) qs.set('month', opts.month);
      if (opts.monthFrom) qs.set('month_from', opts.monthFrom);
      if (opts.monthTo) qs.set('month_to', opts.monthTo);
      if (opts.date) qs.set('date', opts.date);
      if (opts.dateFrom) qs.set('date_from', opts.dateFrom);
      if (opts.dateTo) qs.set('date_to', opts.dateTo);
      if (opts.lockedOnly !== false) qs.set('locked_only', '1');
      if (opts.excludeMonth) qs.set('exclude_month', opts.excludeMonth);
      qs.set('limit', String(opts.limit || 20000));

      const queryStr = qs.toString();
      const cacheKey = `samsung_rec_${this.namespace}_${tableName}_${queryStr}`;

      try {
        const res = await this.request(
          `/api/v1/${this.namespace}/records/${encodeURIComponent(tableName)}?${queryStr}`,
          { timeoutMs: opts.timeoutMs || 6500 }
        );
        const rows = Array.isArray(res?.rows) ? res.rows.map(cleanArchiveRow) : [];
        await idbSet(cacheKey, { rows, cached_at: Date.now() });
        return { ok: true, rows, fromOfflineCache: false, online: true };
      } catch (err) {
        const cached = await idbGet(cacheKey);
        return {
          ok: Boolean(cached),
          rows: Array.isArray(cached?.rows) ? cached.rows : [],
          fromOfflineCache: true,
          online: false,
          error: String(err?.message || err),
        };
      }
    }

    _persistLockedMonthsSet() {
      if (!this._lockedMonthsSet) return;
      try {
        localStorage.setItem(this.lockedMonthsCacheKey, JSON.stringify(Array.from(this._lockedMonthsSet)));
      } catch (_) {}
    }

    async getOverview() {
      const ov = await this.request(`/api/v1/${this.namespace}/overview`, { timeoutMs: 6000 });
      if (Array.isArray(ov?.months)) {
        this._lockedMonthsSet = new Set(ov.months.filter((m) => m.locked).map((m) => m.month_key));
        this._lockedMonthsFetchedAt = Date.now();
        this._persistLockedMonthsSet();
      }
      return ov;
    }

    async getLockedMonthsSet(force = false) {
      if (!force && this._lockedMonthsSet && (Date.now() - this._lockedMonthsFetchedAt < 60000)) {
        return this._lockedMonthsSet;
      }
      try {
        const ov = await this.getOverview();
        if (Array.isArray(ov?.months)) {
          return this._lockedMonthsSet;
        }
      } catch (_) {}
      return this._lockedMonthsSet || new Set();
    }

    async lockMonth(monthKey, { lockedBy = 'app_admin', notes = '' } = {}) {
      const res = await this.request(`/api/v1/${this.namespace}/lock-month`, {
        method: 'POST',
        timeoutMs: 25000,
        body: JSON.stringify({
          month_key: monthKey,
          sync_first: true,
          locked_by: lockedBy,
          notes: notes || `Tutup buku dari aplikasi (${new Date().toISOString()})`,
        }),
      });
      if (!this._lockedMonthsSet) this._lockedMonthsSet = new Set();
      this._lockedMonthsSet.add(monthKey);
      this._lockedMonthsFetchedAt = Date.now();
      this._persistLockedMonthsSet();
      return res;
    }

    async unlockMonth(monthKey, { pin = '', adminSessionToken = '', reason = '' } = {}) {
      const admTok = adminSessionToken || (this.adminSessionTokenGetter ? this.adminSessionTokenGetter() : '');
      const res = await this.request(`/api/v1/${this.namespace}/unlock-month`, {
        method: 'POST',
        timeoutMs: 15000,
        body: JSON.stringify({
          month_key: monthKey,
          pin: String(pin || '').trim(),
          admin_session_token: String(admTok || '').trim(),
          reason: reason || 'Unlock darurat manual dari aplikasi',
        }),
      });
      if (this._lockedMonthsSet) {
        this._lockedMonthsSet.delete(monthKey);
        this._persistLockedMonthsSet();
      }
      return res;
    }

    async verifyReset(monthKey) {
      return this.request(
        `/api/v1/${this.namespace}/verify-reset?month=${encodeURIComponent(monthKey)}&live_supabase=1`,
        { timeoutMs: 35000 }
      );
    }

    async assertSafeBeforeReset(monthKey) {
      const res = await this.verifyReset(monthKey);
      if (!res?.safe_to_reset) {
        const reasons = [];
        if (!res?.locked) reasons.push(`Arsip bulan ${monthKey} di Samsung BELUM dikunci (Tutup Buku)`);
        if (res?.locked && !res?.digest_verified) reasons.push(`Integritas SHA-256 bulan ${monthKey} belum cocok`);
        if (res?.count_mismatches && Object.keys(res.count_mismatches).length > 0) {
          reasons.push(`Jumlah record belum lengkap di Samsung: ${JSON.stringify(res.count_mismatches)}`);
        }
        if (res?.supabase_check_error) {
          reasons.push(`Gagal count-check Supabase: ${res.supabase_check_error}`);
        }
        throw new Error(`RESET SUPABASE DIBLOKIR!\n\n- ${reasons.join('\n- ')}\n\nKlik tombol "Tutup Buku & Kunci Bulan ke Samsung" terlebih dahulu.`);
      }
      return res;
    }

    /**
     * Dipakai tombol "Hapus Semua Data Full": mengecek SEMUA bulan yang masih memiliki
     * data aktif di Supabase (bulan lalu maupun bulan berjalan) agar tidak ada data
     * yang terhapus sebelum di-LOCK & count-check di Samsung Note 20.
     */
    async assertSafeBeforeFullReset(candidateMonths = []) {
      const uniqueMonths = Array.from(new Set((candidateMonths || []).filter((m) => /^\d{4}-\d{2}$/.test(String(m || '')))));
      const results = [];
      for (const mk of uniqueMonths) {
        const res = await this.verifyReset(mk);
        const sbCounts = res?.supabase_live_counts || {};
        const liveTotal = Object.values(sbCounts).reduce((s, v) => s + Number(v || 0), 0);
        // Jika di Supabase bulan ini memang sudah 0 dan di Samsung juga 0 (bulan kosong), boleh dilewati
        if (liveTotal === 0 && Number(res?.total_records || 0) === 0) {
          results.push(res);
          continue;
        }
        if (!res?.safe_to_reset) {
          const reasons = [];
          if (!res?.locked) reasons.push(`Bulan ${mk} masih memiliki ${liveTotal} data di Supabase dan BELUM dikunci di Samsung`);
          if (res?.locked && !res?.digest_verified) reasons.push(`Integritas SHA-256 bulan ${mk} belum cocok`);
          if (res?.count_mismatches && Object.keys(res.count_mismatches).length > 0) {
            reasons.push(`Jumlah record bulan ${mk} belum lengkap di Samsung: ${JSON.stringify(res.count_mismatches)}`);
          }
          if (res?.supabase_check_error) reasons.push(`Gagal count-check ${mk}: ${res.supabase_check_error}`);
          throw new Error(`HAPUS DATA FULL DIBLOKIR!\n\n- ${reasons.join('\n- ')}\n\nKlik tombol "Tutup Buku & Kunci Bulan" untuk bulan ${mk} terlebih dahulu supaya data aman di Samsung sebelum Supabase dikosongkan.`);
        }
        results.push(res);
      }
      return results;
    }

    /**
     * Gabungkan data arsip Samsung + data live Supabase tanpa duplikat by ID.
     * - Bulan yang sudah LOCKED di Samsung tetap dipertahankan (aman dari reset bulanan).
     * - Bulan aktif / belum di-lock mengikuti Supabase Live sepenuhnya (perubahan/hapus langsung sinkron).
     */
    static mergeRows(archivedRows = [], liveRows = [], idField = 'id', { markArchivedOnly = false } = {}) {
      const map = new Map();
      const liveIds = new Set();

      for (const r of (liveRows || [])) {
        if (!r || r[idField] === undefined || r[idField] === null) continue;
        liveIds.add(String(r[idField]));
      }

      for (const raw of (archivedRows || [])) {
        if (!raw || raw[idField] === undefined || raw[idField] === null) continue;
        const clean = cleanArchiveRow(raw);
        const key = String(clean[idField]);
        if (markArchivedOnly && !liveIds.has(key)) {
          clean._fromSamsungArchive = true;
        }
        map.set(key, clean);
      }

      for (const r of (liveRows || [])) {
        if (!r || r[idField] === undefined || r[idField] === null) continue;
        const key = String(r[idField]);
        map.set(key, r);
      }

      return Array.from(map.values());
    }

    /**
     * Anti Double-Counting `opening_balances` untuk `kas_pribadi`:
     * Menghitung himpunan bulan (`YYYY-MM`) yang transaksi detailnya berasal dari arsip Samsung,
     * lalu memfilter `opening_balances` yang mewakili carry-over bulan yang sudah terarsip.
     */
    static extractArchivedMonthsFromRows(rows = [], dateField = 'date') {
      const set = new Set();
      for (const r of (rows || [])) {
        const mk = monthKeyFromDate(r?.[dateField] || r?.dateKey || r?.date_key || r?.month_key || r?.monthKey);
        if (mk) set.add(mk);
      }
      return set;
    }

    static isOpeningBalanceSupersededByArchive(obRow, archivedTxMonthsSet) {
      if (!obRow || !archivedTxMonthsSet || !archivedTxMonthsSet.size) return false;
      const mk = monthKeyFromDate(obRow.month_key || obRow.monthKey || obRow.date);
      if (!mk) return false;
      const prevMk = previousMonthKey(mk);
      return Boolean(prevMk && archivedTxMonthsSet.has(prevMk));
    }

    static previousMonthKey(mk) {
      return previousMonthKey(mk);
    }
  }

  globalScope.SamsungArchive = {
    Client: SamsungArchiveClient,
    createClient: (opts) => new SamsungArchiveClient(opts),
    mergeRows: SamsungArchiveClient.mergeRows,
    extractArchivedMonthsFromRows: SamsungArchiveClient.extractArchivedMonthsFromRows,
    isOpeningBalanceSupersededByArchive: SamsungArchiveClient.isOpeningBalanceSupersededByArchive,
    previousMonthKey: SamsungArchiveClient.previousMonthKey,
    DEFAULT_ARCHIVE_TOKEN,
  };
})(typeof window !== 'undefined' ? window : globalThis);
