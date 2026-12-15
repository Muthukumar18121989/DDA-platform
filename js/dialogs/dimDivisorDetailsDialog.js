/**
 * Dim divisor structure details — opened from the "Structure Details" link
 * in Other Terms > Dim Divisor's table.
 *
 * Shows the cubic volume threshold bands behind one line's dim weight
 * divisor code. Same 2-level header / editable-cell / trash-per-row grid
 * shape as the Services rate grid, just with different columns.
 */
(function (DA) {
  'use strict';

  var el = DA.dom.el;

  DA.dialogs = DA.dialogs || {};

  /**
   * @param {Object} row  the Dim Divisor table row whose Structure Details
   *                      link was clicked -- carries the divisor code shown
   */
  DA.dialogs.DimDivisorDetailsDialog = function DimDivisorDetailsDialog(row) {
    var C = DA.components;
    var service = row.coreServiceLabel || row.serviceGroup;
    // Edits here are held until Apply, which records them; Cancel, Escape
    // or closing the dialog drops them without a trace in the log.
    var changes = DA.ChangeSet({
      module: 'Dimensional Weight',
      configurationName: 'Dim Divisor · ' + service,
      level: 'L0',
      serviceId: service
    });

    var grid = el('table', { className: 'matrix' }, [
      el('caption', { className: 'u-visually-hidden', text: 'Cubic volume threshold bands' }),
      el('thead', {}, [
        el('tr', {}, [
          el('th', { attrs: { scope: 'colgroup', colspan: 2 }, text: 'Cubic Volume Threshold' }),
          el('th', { attrs: { scope: 'col' }, text: 'Dim Weight Divisor' }),
          el('th', { attrs: { scope: 'col' }, text: '' })
        ]),
        el('tr', {}, [
          el('th', { className: 'matrix__rowhead', attrs: { scope: 'col' }, text: 'Volume (cu.in)' }),
          el('th', { className: 'matrix__rowhead', attrs: { scope: 'col' }, text: '' }),
          el('th', { className: 'matrix__rowhead', attrs: { scope: 'col' }, text: 'Zone : All' }),
          el('th', { attrs: { scope: 'col' }, text: '' })
        ])
      ]),
      el('tbody', {}, [
        el('tr', {}, [
          el('td', { className: 'matrix__cell' }, [changes.cell(row.cubicVolumeFrom || '0.0', {
            field: 'Cubic volume threshold (cu.in)',
            item: service,
            apply: function (v) { row.cubicVolumeFrom = v; }
          })]),
          el('td', { className: 'matrix__cell' }, [el('span', { className: 'cell-value' }, [
            el('span', { className: 'u-italic', text: 'or more' })
          ])]),
          el('td', { className: 'matrix__cell' }, [changes.cell(row.divisor || '-', {
            field: 'Dimensional divisor',
            item: service,
            apply: function (v) { row.divisor = v; }
          })]),
          el('td', {}, [
            el('button', {
              className: 'icon-action u-tap-target',
              attrs: {
                type: 'button',
                disabled: true,
                'aria-label': 'Remove threshold band',
                title: 'The last threshold band can’t be removed'
              }
            }, [DA.icons.trash(14)])
          ])
        ])
      ])
    ]);

    var body = el('div', {}, [
      C.SelectField({
        label: 'Select Dim Divisor Code',
        value: row.divisorCode || '01 - Dim Weight Divisor',
        options: [row.divisorCode || '01 - Dim Weight Divisor'].map(function (value) {
          return { value: value, label: value };
        })
      }),
      el('div', { className: 'card', style: { 'margin-top': 'var(--space-4)' } }, [
        el('div', { className: 'grid-scroll scroll-area' }, [grid])
      ]),
      el('div', { style: { padding: 'var(--space-4) 0 0' } }, [
        el('a', { className: 'link-with-icon', attrs: { href: '#add-threshold-band' } }, [
          DA.icons.plusCircle(18),
          el('span', { text: 'Add threshold band' })
        ])
      ]),
      el('div', { className: 'dialog-footer' }, [
        changes.statusNode(),
        (function () {
          var apply = C.Button({
            label: 'Apply',
            variant: 'primary',
            shape: 'pill',
            icon: DA.icons.chevronRight(14, ''),
            iconPosition: 'end',
            onClick: function () {
              // Apply opens the review drawer; the dialog closes only once
              // the changes are confirmed (or there were none to save).
              changes.save().then(function (rows) {
                if (rows) modal.close();
              }, function () { /* the status line already says it failed */ });
            }
          });
          changes.trackLabel(apply.querySelector('span'), function (n) {
            return n ? 'Apply ' + n + (n === 1 ? ' change' : ' changes') : 'Apply';
          });
          return apply;
        })(),
        C.Button({
          label: 'Cancel',
          variant: 'link',
          onClick: function () { modal.close(); }
        })
      ])
    ]);

    var modal = C.Modal({
      titleRule: true,
      title: 'Details',
      body: body
    });

    return modal;
  };
})(window.DA);
