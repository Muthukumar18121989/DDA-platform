/**
 * Activity log — the audit trail behind the Activity Log page.
 *
 * Every committed configuration change (a Save Changes, an Apply, a Save on a
 * scenario drawer) calls `DA.activityLog.record(...)` once per change. Nothing
 * here can edit or delete a record: the module exposes `record` and `query`
 * only, and every stored record is frozen.
 *
 * Storage goes through an adapter with two async methods, `insert(record)`
 * and `all()`. The default adapter keeps the log in localStorage so it
 * survives a refresh in this front-end-only build. A production backend
 * replaces it with `DA.activityLog.setAdapter(apiAdapter)`, where `insert`
 * POSTs to the server (which writes the record in the same transaction as
 * the configuration change) and `all` / `query` read from it. The record
 * shape below is the `activity_logs` row, field for field.
 */
(function (DA) {
  'use strict';

  var STORAGE_KEY = 'da.activityLogs.v1';

  var MODULES = ['Pricing', 'Dimensional Weight', 'Incentives', 'Accessorials', 'Tier Incentives', 'Scenarios'];
  var LEVELS = ['L0', 'L1', 'L2', 'L4'];
  var ACTIONS = ['Created', 'Updated', 'Deleted', 'Attached', 'Detached', 'Activated', 'Deactivated'];

  /* ---- Storage adapters --------------------------------------------------- */

  function localStorageAdapter() {
    function read() {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      var parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) throw new Error('Activity log storage is not a list.');
      return parsed;
    }

    return {
      name: 'localStorage',
      insert: function (record) {
        return new Promise(function (resolve) {
          var rows = read();
          rows.push(record);
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify(rows));
          resolve(record);
        });
      },
      all: function () {
        return new Promise(function (resolve) { resolve(read()); });
      }
    };
  }

  var adapter = localStorageAdapter();
  var listeners = [];

  /* ---- Helpers ------------------------------------------------------------- */

  function deepFreeze(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      Object.freeze(value);
      Object.keys(value).forEach(function (key) { deepFreeze(value[key]); });
    }
    return value;
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function randomToken(length) {
    var alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    var out = '';
    var bytes = window.crypto && window.crypto.getRandomValues
      ? window.crypto.getRandomValues(new Uint8Array(length))
      : null;
    for (var i = 0; i < length; i++) {
      var n = bytes ? bytes[i] : Math.floor(Math.random() * 256);
      out += alphabet[n % alphabet.length];
    }
    return out;
  }

  function newIds(now) {
    var stamp = now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate());
    var token = randomToken(6);
    return {
      id: (window.crypto && window.crypto.randomUUID) ? window.crypto.randomUUID() : stamp + '-' + randomToken(16),
      activityId: 'ACT-' + stamp + '-' + token
    };
  }

  function nullable(value) {
    return value === undefined || value === '' ? null : value;
  }

  /* ---- Context ------------------------------------------------------------- */

  /**
   * What the user is working on right now: the packet, scenario and bid the
   * pricing screens are scoped to. Screens update it as their pickers change,
   * so a record made from a grid knows which deal it belongs to.
   */
  var context = {};

  function setContext(next) {
    context = Object.assign({}, context, next || {});
  }

  /* ---- Writing ------------------------------------------------------------- */

  /**
   * Records one committed change. Call only after the change has been
   * applied: a cancelled or failed edit must never reach here.
   *
   * entry: { module, actionType, configurationName, configurationId?,
   *          configurationLevel?, scenarioId?, accountId?, serviceId?,
   *          previousValue?, newValue?, changeDescription?, reason?, source?,
   *          related? }
   */
  function record(entry) {
    entry = entry || {};
    if (MODULES.indexOf(entry.module) === -1) {
      return Promise.reject(new Error('Unknown activity module: ' + entry.module));
    }
    if (ACTIONS.indexOf(entry.actionType) === -1) {
      return Promise.reject(new Error('Unknown activity action: ' + entry.actionType));
    }
    if (!entry.configurationName) {
      return Promise.reject(new Error('An activity needs a configuration name.'));
    }

    var user = (DA.session && DA.session.currentUser) || {};
    var now = new Date();
    var ids = newIds(now);

    var row = deepFreeze({
      id: ids.id,
      activity_id: ids.activityId,
      user_id: nullable(user.id),
      user_name: nullable(user.name),
      action_type: entry.actionType,
      module: entry.module,
      configuration_name: entry.configurationName,
      configuration_id: nullable(entry.configurationId),
      configuration_level: LEVELS.indexOf(entry.configurationLevel) === -1 ? null : entry.configurationLevel,
      scenario_id: nullable(entry.scenarioId !== undefined ? entry.scenarioId : context.scenario),
      account_id: nullable(entry.accountId !== undefined ? entry.accountId : context.bid),
      service_id: nullable(entry.serviceId),
      packet_id: nullable(entry.packetId !== undefined ? entry.packetId : context.packetId),
      previous_value: entry.previousValue === undefined ? null : entry.previousValue,
      new_value: entry.newValue === undefined ? null : entry.newValue,
      change_description: nullable(entry.changeDescription),
      reason: nullable(entry.reason),
      source: entry.source || 'UI',
      related: nullable(entry.related),
      created_at: now.toISOString()
    });

    return adapter.insert(row).then(function (saved) {
      listeners.forEach(function (fn) { try { fn(saved); } catch (e) { /* listener errors stay local */ } });
      return saved;
    });
  }

  /** Records several changes in order; resolves once all are stored. */
  function recordAll(entries) {
    return entries.reduce(function (chain, entry) {
      return chain.then(function (saved) {
        return record(entry).then(function (row) { return saved.concat([row]); });
      });
    }, Promise.resolve([]));
  }

  /* ---- Reading ------------------------------------------------------------- */

  function startOfDay(date) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
  }

  function haystack(row) {
    return [
      row.activity_id, row.user_name, row.module, row.configuration_name,
      row.configuration_level, row.action_type, row.change_description,
      row.scenario_id, row.account_id, row.service_id, row.reason
    ].join(' ').toLowerCase();
  }

  var SORTABLE = {
    created_at: function (row) { return row.created_at; },
    user_name: function (row) { return (row.user_name || '').toLowerCase(); },
    module: function (row) { return row.module; },
    configuration_name: function (row) { return row.configuration_name.toLowerCase(); },
    configuration_level: function (row) { return row.configuration_level || ''; },
    action_type: function (row) { return row.action_type; }
  };

  /**
   * params: { search, from, to (YYYY-MM-DD, inclusive), user, module, level,
   *           action, sortKey, sortDir ('asc'|'desc'), page (1-based),
   *           pageSize }
   * Resolves to { rows, total, page, pageSize, pageCount, stats, users }.
   */
  function query(params) {
    params = params || {};
    return adapter.all().then(function (all) {
      var needle = (params.search || '').trim().toLowerCase();
      var from = params.from ? new Date(params.from + 'T00:00:00') : null;
      var to = params.to ? new Date(params.to + 'T00:00:00') : null;
      if (to) to.setDate(to.getDate() + 1);

      var filtered = all.filter(function (row) {
        var at = new Date(row.created_at);
        if (from && at < from) return false;
        if (to && at >= to) return false;
        if (params.user && row.user_name !== params.user) return false;
        if (params.module && row.module !== params.module) return false;
        if (params.level && row.configuration_level !== params.level) return false;
        if (params.action && row.action_type !== params.action) return false;
        if (needle && haystack(row).indexOf(needle) === -1) return false;
        return true;
      });

      var key = SORTABLE[params.sortKey] ? params.sortKey : 'created_at';
      var dir = params.sortDir === 'asc' ? 1 : -1;
      var pick = SORTABLE[key];
      filtered.sort(function (a, b) {
        var x = pick(a);
        var y = pick(b);
        if (x < y) return -1 * dir;
        if (x > y) return 1 * dir;
        return a.created_at < b.created_at ? 1 : -1;
      });

      var pageSize = params.pageSize || 20;
      var pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
      var page = Math.min(Math.max(1, params.page || 1), pageCount);
      var start = (page - 1) * pageSize;

      var today = startOfDay(new Date());
      var users = [];
      all.forEach(function (row) {
        if (row.user_name && users.indexOf(row.user_name) === -1) users.push(row.user_name);
      });
      var latest = all.reduce(function (max, row) {
        return !max || row.created_at > max ? row.created_at : max;
      }, null);

      return {
        rows: filtered.slice(start, start + pageSize).map(deepFreeze),
        total: filtered.length,
        page: page,
        pageSize: pageSize,
        pageCount: pageCount,
        users: users.sort(),
        stats: {
          total: all.length,
          today: all.filter(function (row) { return new Date(row.created_at) >= today; }).length,
          users: users.length,
          last: latest
        }
      };
    });
  }

  function onRecord(fn) {
    listeners.push(fn);
    return function () {
      listeners = listeners.filter(function (other) { return other !== fn; });
    };
  }

  DA.activityLog = {
    MODULES: MODULES,
    LEVELS: LEVELS,
    ACTIONS: ACTIONS,
    record: record,
    recordAll: recordAll,
    query: query,
    onRecord: onRecord,
    setContext: setContext,
    getContext: function () { return Object.assign({}, context); },
    setAdapter: function (next) { adapter = next; },
    adapterName: function () { return adapter.name || 'custom'; }
  };
})(window.DA);
