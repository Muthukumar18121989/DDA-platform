/**
 * Activity Log — every committed configuration change, newest first.
 *
 * Reached from "Activity Log" in the app header on any screen. Reads only
 * through DA.activityLog.query, so the page works the same once the store
 * adapter points at a server. Records are read-only here: there is no edit
 * or delete affordance anywhere on the page or in the detail drawer.
 *
 * Layout: heading + a compact line of summary figures, one filter row,
 * the log table with sortable columns, and pagination. A row's View opens
 * the detail drawer with the before/after comparison.
 */
(function (DA) {
  'use strict';

  var el = DA.dom.el;
  var C = DA.components;

  var PAGE_SIZES = [10, 20, 50];

  var ACTION_TONE = {
    Created: 'success',
    Attached: 'success',
    Activated: 'success',
    Updated: 'info',
    Deleted: 'error',
    Detached: 'warning',
    Deactivated: 'warning'
  };

  var dateTime = new Intl.DateTimeFormat('en-US', {
    month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit'
  });
  var fullDateTime = new Intl.DateTimeFormat('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
    hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short'
  });

  function formatWhen(iso) { return iso ? dateTime.format(new Date(iso)) : '—'; }
  function formatWhenFull(iso) { return iso ? fullDateTime.format(new Date(iso)) : '—'; }

  function actionBadge(action) {
    return el('span', {
      className: 'badge badge--' + (ACTION_TONE[action] || 'neutral') + ' activity-action',
      text: action
    });
  }

  function display(value) {
    if (value === null || value === undefined || value === '') return '—';
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value);
  }

  /* ---- Detail drawer ------------------------------------------------------ */

  function detailRow(label, value) {
    if (value === null || value === undefined || value === '') return null;
    return el('div', { className: 'activity-detail__item' }, [
      el('dt', { text: label }),
      el('dd', {}, [typeof value === 'string' ? el('span', { text: value }) : value])
    ]);
  }

  function asObject(value) {
    if (value === null || value === undefined) return null;
    if (typeof value === 'object' && !Array.isArray(value)) return value;
    return { Value: value };
  }

  /** Before vs after, one row per field the record carries. */
  function comparison(row) {
    var before = asObject(row.previous_value);
    var after = asObject(row.new_value);
    var keys = [];
    [before, after].forEach(function (obj) {
      Object.keys(obj || {}).forEach(function (key) { if (keys.indexOf(key) === -1) keys.push(key); });
    });
    if (!keys.length) {
      return el('p', { className: 'activity-detail__none', text: 'No field values were captured for this activity.' });
    }

    var mode = !before ? 'created' : !after ? 'deleted' : 'updated';
    var head = mode === 'created'
      ? ['Field', 'New value']
      : mode === 'deleted'
        ? ['Field', 'Value when deleted']
        : ['Field', 'Previous value', 'Updated value'];

    return el('table', { className: 'activity-diff activity-diff--' + mode }, [
      el('caption', { className: 'u-visually-hidden', text: 'Before and after values' }),
      el('thead', {}, [el('tr', {}, head.map(function (label) {
        return el('th', { attrs: { scope: 'col' }, text: label });
      }))]),
      el('tbody', {}, keys.map(function (key) {
        var cells = [el('th', { attrs: { scope: 'row' }, text: key })];
        if (mode === 'created') {
          cells.push(el('td', { className: 'activity-diff__new', text: display(after[key]) }));
        } else if (mode === 'deleted') {
          cells.push(el('td', { className: 'activity-diff__old', text: display(before[key]) }));
        } else {
          var changed = display(before[key]) !== display(after[key]);
          cells.push(el('td', {
            className: changed ? 'activity-diff__old' : 'activity-diff__same',
            text: display(before[key])
          }, []));
          cells.push(el('td', {
            className: changed ? 'activity-diff__new' : 'activity-diff__same',
            text: display(after[key])
          }));
        }
        return el('tr', {}, cells);
      }))
    ]);
  }

  function relatedList(related) {
    if (!related || typeof related !== 'object') return null;
    var keys = Object.keys(related);
    if (!keys.length) return null;
    return el('dl', { className: 'activity-detail__list' }, keys.map(function (key) {
      return detailRow(key, display(related[key]));
    }));
  }

  function references(row) {
    var items = [
      detailRow('Analyzer packet', row.packet_id),
      detailRow('Scenario', row.scenario_id),
      detailRow('Account / bid', row.account_id),
      detailRow('Service', row.service_id),
      detailRow('Configuration ID', row.configuration_id)
    ].filter(Boolean);
    return items.length
      ? el('dl', { className: 'activity-detail__list' }, items)
      : el('p', { className: 'activity-detail__none', text: 'No scenario, account or service reference.' });
  }

  function openDetail(row, trigger) {
    var body = el('div', { className: 'activity-detail' }, [
      el('p', { className: 'activity-detail__summary', text: row.change_description || '' }),

      el('h3', { className: 'activity-detail__heading', text: 'What changed' }),
      comparison(row),

      row.reason ? el('h3', { className: 'activity-detail__heading', text: 'Reason for change' }) : null,
      row.reason ? el('p', { text: row.reason }) : null,

      el('h3', { className: 'activity-detail__heading', text: 'Activity' }),
      el('dl', { className: 'activity-detail__list' }, [
        detailRow('Activity ID', el('code', { text: row.activity_id })),
        detailRow('User', row.user_name + (row.user_id ? ' (' + row.user_id + ')' : '')),
        detailRow('Date and time', formatWhenFull(row.created_at)),
        detailRow('Module', row.module),
        detailRow('Configuration', row.configuration_name),
        detailRow('Configuration level', row.configuration_level || 'Not set'),
        detailRow('Action', actionBadge(row.action_type)),
        detailRow('Source', row.source)
      ]),

      el('h3', { className: 'activity-detail__heading', text: 'References' }),
      references(row),

      relatedList(row.related) ? el('h3', { className: 'activity-detail__heading', text: 'Related' }) : null,
      relatedList(row.related),

      el('p', {
        className: 'activity-detail__footnote',
        text: 'Activity records are permanent and cannot be edited or deleted.'
      })
    ]);

    C.Modal({
      variant: 'drawer',
      title: row.configuration_name,
      titleExtras: [actionBadge(row.action_type)],
      returnFocusTo: trigger,
      body: body
    }).open();
  }

  /* ---- Page --------------------------------------------------------------- */

  DA.pages = DA.pages || {};

  DA.pages.ActivityLogPage = function ActivityLogPage(options) {
    options = options || {};
    var log = DA.activityLog;

    var state = {
      search: '', from: '', to: '', user: '', module: '', level: '', action: '',
      sortKey: 'created_at', sortDir: 'desc', page: 1, pageSize: 20
    };
    var requestId = 0;
    var knownUsers = [];

    var statsMount = el('div', { className: 'activity-stats' });
    var filtersMount = el('div', {});
    var tableMount = el('div', { className: 'activity-table' });
    var pagerMount = el('div', {});
    var liveRegion = el('p', { className: 'u-visually-hidden', attrs: { role: 'status', 'aria-live': 'polite' } });

    function hasFilters() {
      return Boolean(state.search || state.from || state.to || state.user || state.module || state.level || state.action);
    }

    /* Summary figures: compact, one line, not dashboard tiles. */
    function renderStats(stats) {
      function stat(label, value) {
        return el('div', { className: 'activity-stats__item' }, [
          el('span', { className: 'activity-stats__value', text: String(value) }),
          el('span', { className: 'activity-stats__label', text: label })
        ]);
      }
      DA.dom.clear(statsMount).appendChild(el('div', { className: 'activity-stats__row' }, [
        stat('Total activities', stats.total),
        stat('Changes today', stats.today),
        stat(stats.users === 1 ? 'User' : 'Users', stats.users),
        stat('Last activity', stats.last ? formatWhen(stats.last) : '—')
      ]));
    }

    function selectOptions(values, allLabel) {
      return [{ value: '', label: allLabel }].concat(values.map(function (v) { return { value: v, label: v }; }));
    }

    function dateField(label, key) {
      var field = C.Field({ label: label, type: 'date', value: state[key] });
      field.input.addEventListener('change', function () {
        state[key] = field.input.value;
        state.page = 1;
        load();
      });
      return field;
    }

    function renderFilters() {
      function select(label, key, values, allLabel) {
        return el('div', { className: 'view-filters__field activity-filters__select' }, [
          C.SelectField({
            label: label,
            value: state[key],
            options: selectOptions(values, allLabel),
            onChange: function (value) { state[key] = value; state.page = 1; load(); }
          })
        ]);
      }

      var search = C.SearchField({
        id: 'activity-search',
        label: 'Search activity',
        placeholder: 'Search activity',
        clearable: true,
        onSearch: function (value) { state.search = value; state.page = 1; load(); }
      });
      var searchInput = search.querySelector('input');
      if (searchInput) searchInput.value = state.search;

      DA.dom.clear(filtersMount).appendChild(el('div', { className: 'view-filters activity-filters' }, [
        el('div', { className: 'activity-filters__search' }, [search]),
        el('div', { className: 'view-filters__field activity-filters__date' }, [dateField('From', 'from')]),
        el('div', { className: 'view-filters__field activity-filters__date' }, [dateField('To', 'to')]),
        select('User', 'user', knownUsers, 'All users'),
        select('Module', 'module', log.MODULES, 'All modules'),
        select('Level', 'level', log.LEVELS, 'All levels'),
        select('Action', 'action', log.ACTIONS, 'All actions'),
        C.Button({
          label: 'Clear All Filters',
          variant: 'ghost',
          icon: DA.icons.refresh(15),
          iconPosition: 'end',
          disabled: !hasFilters(),
          onClick: function () {
            state.search = state.from = state.to = state.user = state.module = state.level = state.action = '';
            state.page = 1;
            renderFilters();
            load();
          }
        })
      ]));
    }

    function sortHeader(label, key) {
      return function () {
        var active = state.sortKey === key;
        var dir = active ? state.sortDir : null;
        return el('button', {
          className: 'activity-sort' + (active ? ' is-active' : ''),
          attrs: {
            type: 'button',
            'aria-label': 'Sort by ' + label + (active ? ', sorted ' + (dir === 'asc' ? 'ascending' : 'descending') : '')
          },
          on: {
            click: function () {
              if (state.sortKey === key) {
                state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
              } else {
                state.sortKey = key;
                state.sortDir = key === 'created_at' ? 'desc' : 'asc';
              }
              state.page = 1;
              load();
            }
          }
        }, [
          el('span', { text: label }),
          active
            ? (dir === 'asc' ? DA.icons.chevronUp(12) : DA.icons.chevronDown(12))
            : el('span', { className: 'activity-sort__idle', attrs: { 'aria-hidden': 'true' } })
        ]);
      };
    }

    function columns() {
      return [
        { key: 'created_at', label: 'Date & Time', width: '170px', className: 'is-plain is-numeric',
          renderHeader: sortHeader('Date & Time', 'created_at'),
          render: function (row) {
            return el('time', { attrs: { datetime: row.created_at, title: formatWhenFull(row.created_at) }, text: formatWhen(row.created_at) });
          } },
        { key: 'user_name', label: 'User', width: '170px', className: 'is-plain',
          renderHeader: sortHeader('User', 'user_name'),
          render: function (row) { return row.user_name || '—'; } },
        { key: 'module', label: 'Module', width: '140px', className: 'is-plain',
          renderHeader: sortHeader('Module', 'module') },
        { key: 'configuration_name', label: 'Configuration', width: '240px', className: 'is-plain',
          renderHeader: sortHeader('Configuration', 'configuration_name'),
          render: function (row) {
            return el('span', { className: 'activity-config' }, [
              el('span', { text: row.configuration_name }),
              row.scenario_id ? el('span', { className: 'activity-config__scope', text: row.scenario_id + (row.account_id ? ' · ' + row.account_id : '') }) : null
            ]);
          } },
        { key: 'configuration_level', label: 'Level', width: '70px', className: 'is-plain',
          renderHeader: sortHeader('Level', 'configuration_level'),
          render: function (row) { return row.configuration_level || '—'; } },
        { key: 'action_type', label: 'Action', width: '110px', className: 'is-plain',
          renderHeader: sortHeader('Action', 'action_type'),
          render: function (row) { return actionBadge(row.action_type); } },
        { key: 'change_description', label: 'Changes', width: '340px', className: 'is-plain activity-changes',
          render: function (row) { return row.change_description || '—'; } },
        { key: 'details', label: 'Details', width: '90px', className: 'is-plain',
          render: function (row) {
            var button = el('button', {
              className: 'link-button',
              attrs: { type: 'button', 'aria-label': 'View details for ' + row.activity_id },
              on: { click: function () { openDetail(row, button); } }
            }, [el('span', { text: 'View' }), DA.icons.chevronRight(14, '')]);
            return button;
          } }
      ];
    }

    function emptyState(stats) {
      if (stats.total === 0) {
        return C.EmptyState({
          title: 'No activity yet',
          description: 'Changes you save on Pricing Terms, Other Terms, Adjustments, scenarios and account association will be listed here.'
        });
      }
      return el('div', {}, [
        C.EmptyState({
          title: 'No activity matches these filters',
          description: 'Try a wider date range or fewer filters.'
        }),
        el('div', { className: 'activity-empty__action' }, [
          C.Button({
            label: 'Clear All Filters', variant: 'outline', shape: 'pill',
            onClick: function () {
              state.search = state.from = state.to = state.user = state.module = state.level = state.action = '';
              state.page = 1;
              renderFilters();
              load();
            }
          })
        ])
      ]);
    }

    function renderPager(result) {
      if (!result.total) { DA.dom.clear(pagerMount); return; }
      var first = (result.page - 1) * result.pageSize + 1;
      var last = Math.min(result.total, result.page * result.pageSize);

      DA.dom.clear(pagerMount).appendChild(el('nav', { className: 'activity-pager', attrs: { 'aria-label': 'Activity pages' } }, [
        el('span', { className: 'activity-pager__range', text: 'Showing ' + first + '–' + last + ' of ' + result.total }),
        el('label', { className: 'activity-pager__size' }, [
          el('span', { text: 'Rows per page' }),
          (function () {
            var select = el('select', {
              on: { change: function (event) { state.pageSize = Number(event.target.value); state.page = 1; load(); } }
            }, PAGE_SIZES.map(function (size) {
              return el('option', { attrs: { value: size, selected: size === state.pageSize }, text: String(size) });
            }));
            return select;
          })()
        ]),
        el('div', { className: 'activity-pager__nav' }, [
          C.Button({
            label: 'Previous', variant: 'ghost', icon: DA.icons.chevronLeft(14),
            disabled: result.page <= 1,
            onClick: function () { state.page = result.page - 1; load(); }
          }),
          el('span', { className: 'activity-pager__page', text: 'Page ' + result.page + ' of ' + result.pageCount }),
          C.Button({
            label: 'Next', variant: 'ghost', icon: DA.icons.chevronRight(14, ''), iconPosition: 'end',
            disabled: result.page >= result.pageCount,
            onClick: function () { state.page = result.page + 1; load(); }
          })
        ])
      ]));
    }

    function renderLoading() {
      tableMount.setAttribute('aria-busy', 'true');
      if (tableMount.firstChild) {
        tableMount.classList.add('is-loading');
        return;
      }
      DA.dom.clear(tableMount).appendChild(el('div', { className: 'activity-loading' }, [
        el('span', { className: 'activity-loading__spinner', attrs: { 'aria-hidden': 'true' } }),
        el('span', { text: 'Loading activity…' })
      ]));
    }

    function renderError(error) {
      tableMount.removeAttribute('aria-busy');
      tableMount.classList.remove('is-loading');
      DA.dom.clear(pagerMount);
      DA.dom.clear(tableMount).appendChild(el('div', { className: 'activity-error' }, [
        C.Alert({ tone: 'error', message: 'The Activity Log could not be loaded. ' + (error && error.message ? error.message : '') }),
        C.Button({ label: 'Try again', variant: 'outline', shape: 'pill', onClick: load })
      ]));
      liveRegion.textContent = 'The Activity Log could not be loaded.';
    }

    function load() {
      requestId += 1;
      var mine = requestId;
      renderLoading();
      log.query(state).then(function (result) {
        if (mine !== requestId) return;
        tableMount.removeAttribute('aria-busy');
        tableMount.classList.remove('is-loading');

        var usersChanged = result.users.join('|') !== knownUsers.join('|');
        knownUsers = result.users;
        state.page = result.page;
        renderStats(result.stats);
        if (usersChanged) renderFilters();
        else {
          var clear = filtersMount.querySelector('.activity-filters > .button');
          if (clear) clear.disabled = !hasFilters();
        }

        DA.dom.clear(tableMount).appendChild(C.DataTable({
          caption: 'Activity log',
          embedded: true,
          columns: columns(),
          rows: result.rows,
          emptyState: emptyState(result.stats)
        }));
        renderPager(result);
        liveRegion.textContent = result.total + (result.total === 1 ? ' activity' : ' activities') +
          (hasFilters() ? ' match the filters.' : ' in the log.');
      }).catch(function (error) {
        if (mine !== requestId) return;
        renderError(error);
      });
    }

    renderFilters();
    load();

    return el('main', { className: 'page activity-log', attrs: { id: 'main-content' } }, [
      el('div', { className: 'page-back' }, [
        C.Button({
          label: 'Back',
          variant: 'link',
          icon: DA.icons.chevronLeft(14),
          onClick: function () { if (options.onBack) options.onBack(); }
        })
      ]),
      el('div', { className: 'activity-log__header' }, [
        el('div', {}, [
          el('h2', { className: 'activity-log__title title-rule', text: 'Activity Log' }),
          el('p', {
            className: 'activity-log__subtitle',
            text: 'Track and review all configuration changes across pricing, incentives and scenarios.'
          })
        ]),
        statsMount
      ]),
      liveRegion,
      el('section', { className: 'card activity-log__card', attrs: { 'aria-label': 'Activity records' } }, [
        filtersMount,
        tableMount,
        pagerMount
      ])
    ]);
  };
})(window.DA);
