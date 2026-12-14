/**
 * ChangeSet — the edits a grid holds between its pencil and its Save Changes.
 *
 * `set.cell(value, meta)` renders the editable figure every configuration grid
 * already shows (value + pencil). The pencil swaps the figure for an input:
 * Enter or leaving the field stages the new value, Escape cancels and stages
 * nothing. A staged cell is marked until saved.
 *
 * `set.saveLink()` is the grid's Save Changes. Saving applies each staged
 * value (through `meta.apply`) and only then writes one activity record per
 * change, so a cancelled or never-saved edit never reaches the log.
 *
 * `set.stage(entry)` holds a structural change (a band added or removed, a
 * method switched) for the same Save.
 */
(function (DA) {
  'use strict';

  var el = DA.dom.el;

  function displayValue(value) {
    return value === null || value === undefined || value === '' ? '—' : String(value);
  }

  /* ---- Number formats ----------------------------------------------------
     A cell keeps the format of the value it started with: "$250,000.00"
     stays currency with two decimals, "76.3%" a percent with one, "194.0"
     a plain number with one. The user types just the number ("446000",
     "446,000" or "$446000" all work) and the cell formats it. A cell whose
     original value isn't a number (a type label, say) takes text as typed. */

  function formatOf(value) {
    var text = String(value == null ? '' : value).trim();
    var match = /^(-?)(\$?)(-?)([\d,]*)(?:\.(\d+))?(%?)$/.exec(text);
    if (!match || !/\d/.test(match[4] + (match[5] || ''))) return null;
    return {
      currency: match[2] === '$',
      percent: match[6] === '%',
      decimals: match[5] ? match[5].length : 0,
      grouping: match[4].indexOf(',') !== -1 || match[2] === '$'
    };
  }

  /** The bare number for editing: "$250,000.00" -> "250000.00". */
  function toEditable(value, fmt) {
    if (!fmt) return String(value);
    return String(value).replace(/[$,%\s]/g, '');
  }

  /** Parses what was typed; null when it isn't a number. */
  function parseNumber(text) {
    var cleaned = String(text).replace(/[$,%\s]/g, '');
    if (!/^-?(\d+\.?\d*|\.\d+)$/.test(cleaned)) return null;
    return Number(cleaned);
  }

  function formatNumber(number, fmt) {
    var negative = number < 0;
    var fixed = Math.abs(number).toFixed(fmt.decimals);
    var parts = fixed.split('.');
    if (fmt.grouping) parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    var body = parts.join('.');
    return (negative ? '-' : '') + (fmt.currency ? '$' : '') + body + (fmt.percent ? '%' : '');
  }

  var ChangeSet = function ChangeSet(defaults) {
    defaults = defaults || {};
    var pending = [];        // value edits: { key, meta, from, to, node }
    var structural = [];     // whole activity entries
    var statusNodes = [];
    var lastMessage = '';
    var uid = 0;

    function count() { return pending.length + structural.length; }

    function setStatus(message, tone) {
      lastMessage = message;
      statusNodes.forEach(function (node) {
        node.textContent = message;
        node.className = 'save-status' + (tone ? ' save-status--' + tone : '');
      });
    }

    function refreshStatus() {
      var n = count();
      setStatus(n ? n + (n === 1 ? ' unsaved change' : ' unsaved changes') : '', n ? 'pending' : null);
    }

    function findPending(key) {
      for (var i = 0; i < pending.length; i++) if (pending[i].key === key) return pending[i];
      return null;
    }

    /**
     * meta: { field, item, configurationName?, module?, level?, serviceId?,
     *         apply(newValue)?, tone?, italic?, editable? }
     */
    function cell(value, meta) {
      meta = meta || {};
      uid += 1;
      // A caller-supplied key keeps a staged edit attached to its cell when
      // the grid re-renders (a band added above it, say) before Save.
      var key = meta.key || 'c' + uid;
      var committed = value;
      var root = el('span', { className: 'cell-value' });
      var carried = findPending(key);
      if (carried) {
        committed = carried.from;
        value = carried.to;
        carried.render = function (v) { renderRead(v); };
        carried.commit = function () { committed = carried.to; };
      }

      function renderRead(current) {
        DA.dom.clear(root);
        var isPending = Boolean(findPending(key));
        root.classList.toggle('is-pending', isPending);
        root.appendChild(el('span', {
          className: [
            meta.tone ? 'cell-value__text--' + meta.tone : '',
            meta.italic ? 'u-italic' : ''
          ].join(' ').trim() || null,
          text: current
        }));
        if (isPending) {
          root.appendChild(el('span', {
            className: 'cell-value__marker',
            attrs: { title: 'Unsaved. Was ' + displayValue(committed), 'aria-label': 'Unsaved change, was ' + displayValue(committed) }
          }));
        }
        if (meta.editable === false) return;
        root.appendChild(el('button', {
          className: 'icon-action u-tap-target',
          attrs: { type: 'button', 'aria-label': 'Edit ' + (meta.field || 'value') + (meta.item ? ' for ' + meta.item : '') },
          on: { click: function () { renderEdit(current); } }
        }, [DA.icons.pencil(13)]));
      }

      function renderEdit(current) {
        var done = false;
        var input = el('input', {
          className: 'cell-input',
          attrs: { type: 'text', 'aria-label': (meta.field || 'Value') + (meta.item ? ' for ' + meta.item : '') },
          on: {
            keydown: function (event) {
              if (event.key === 'Enter') { event.preventDefault(); finish(true); }
              if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(false); }
            },
            blur: function () { finish(true); }
          }
        });
        var fmt = formatOf(current);
        input.value = toEditable(current, fmt);
        if (fmt) input.setAttribute('inputmode', 'decimal');

        function finish(keep) {
          if (done) return;
          // An emptied field is treated as a cancel, not a blank value.
          if (keep && input.value.trim() === '') keep = false;
          var next = current;
          if (keep) {
            if (fmt) {
              var number = parseNumber(input.value);
              if (number === null) {
                // Not a number: keep the field open and say why, rather
                // than staging text into a numeric cell.
                input.setAttribute('aria-invalid', 'true');
                input.title = 'Enter a number, such as ' + toEditable(current, fmt);
                setStatus('Enter a number for ' + (meta.field || 'this value'), 'error');
                window.setTimeout(function () { input.focus(); }, 0);
                return;
              }
              next = formatNumber(number, fmt);
            } else {
              next = input.value.trim();
            }
          }
          done = true;
          var entry = findPending(key);
          if (keep && next !== current) {
            if (next === committed) {
              pending = pending.filter(function (p) { return p.key !== key; });
            } else if (entry) {
              entry.to = next;
            } else {
              pending.push({ key: key, meta: meta, from: committed, to: next, render: renderRead,
                commit: function () { committed = this.to; } });
            }
          }
          renderRead(next);
          refreshStatus();
          var button = root.querySelector('button');
          if (button) button.focus();
        }

        DA.dom.clear(root).appendChild(input);
        window.setTimeout(function () { input.focus(); input.select(); }, 0);
      }

      renderRead(value);
      return root;
    }

    /** Drops staged value edits whose key starts with `prefix` (a removed row's cells). */
    function forget(prefix) {
      pending = pending.filter(function (p) { return p.key.indexOf(prefix) !== 0; });
      refreshStatus();
    }

    function stage(entry) {
      if (!entry.configurationLevel && defaults.level) {
        entry = Object.assign({}, entry, { configurationLevel: defaults.level });
      }
      structural.push(entry);
      refreshStatus();
    }

    /** Drops a staged structural change by the `stageKey` it was staged with. */
    function unstage(stageKey) {
      structural = structural.filter(function (entry) { return entry.stageKey !== stageKey; });
      refreshStatus();
    }

    function entryFor(change) {
      var meta = change.meta;
      var name = meta.configurationName || defaults.configurationName;
      var label = meta.field + (meta.item ? ' · ' + meta.item : '');
      var previous = {};
      var next = {};
      previous[label] = change.from;
      next[label] = change.to;
      return {
        module: meta.module || defaults.module,
        actionType: 'Updated',
        configurationName: name,
        configurationId: meta.configurationId || defaults.configurationId,
        configurationLevel: meta.level || defaults.level,
        serviceId: meta.serviceId || defaults.serviceId,
        previousValue: previous,
        newValue: next,
        changeDescription: 'Changed ' + meta.field + (meta.item ? ' for ' + meta.item : '') +
          ' from ' + displayValue(change.from) + ' to ' + displayValue(change.to),
        related: meta.related || defaults.related
      };
    }

    /** Applies and records every staged change. Resolves to the records written. */
    function save() {
      if (!count()) {
        setStatus('No changes to save', null);
        return Promise.resolve([]);
      }
      var edits = pending.slice();
      var structure = structural.slice();
      try {
        edits.forEach(function (change) { if (change.meta.apply) change.meta.apply(change.to); });
      } catch (error) {
        setStatus('Save failed. Nothing was recorded.', 'error');
        return Promise.reject(error);
      }
      var entries = structure.concat(edits.map(entryFor));
      return DA.activityLog.recordAll(entries).then(function (rows) {
        pending = [];
        structural = [];
        edits.forEach(function (change) { change.commit(); change.render(change.to); });
        setStatus('Saved ' + rows.length + (rows.length === 1 ? ' change' : ' changes') + ' to the Activity Log', 'success');
        if (defaults.onSaved) defaults.onSaved(rows);
        return rows;
      }, function (error) {
        setStatus('Save failed. Try again.', 'error');
        throw error;
      });
    }

    function statusNode() {
      var node = el('span', { className: 'save-status', attrs: { role: 'status', 'aria-live': 'polite' } });
      node.textContent = lastMessage;
      statusNodes.push(node);
      return node;
    }

    /** The grid footer's Save Changes link, wired to this set, with its status beside it. */
    function saveLink() {
      return el('span', { className: 'save-action' }, [
        statusNode(),
        el('a', {
          className: 'link-with-icon',
          attrs: { href: '#save-changes' },
          on: { click: function (event) { event.preventDefault(); save(); } }
        }, [DA.icons.save(15), el('span', { text: 'Save Changes' })])
      ]);
    }

    return {
      cell: cell,
      stage: stage,
      forget: forget,
      unstage: unstage,
      save: save,
      count: count,
      saveLink: saveLink,
      statusNode: statusNode
    };
  };

  // Shared so any other value input formats and parses the same way.
  ChangeSet.formatOf = formatOf;
  ChangeSet.parseNumber = parseNumber;
  ChangeSet.formatNumber = formatNumber;
  DA.ChangeSet = ChangeSet;
})(window.DA);
