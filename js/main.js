/**
 * Application entry point — mounts the app shell and routes between screens.
 *
 * Screens are swapped below the header, which is re-rendered per screen so a
 * view can add its own return path. When real routing arrives, `navigate` is
 * the single seam to replace.
 */
(function (DA) {
  'use strict';

  var el = DA.dom.el;
  var headerSlot = el('div', { className: 'app-shell__header' });
  var viewport = el('div', { className: 'app-shell__view' });

  // The packet under construction, so a screen can be revisited with its state.
  var current = { packet: null };

  var views = {
    packets: {
      render: function () {
        return DA.pages.AnalyzerPacketsPage({
          rows: DA.data.analyzerPackets,
          currentUser: DA.session.currentUser,
          onNewPacket: function () { navigate('customer-details'); },
          onOpenPacket: function (row) {
            current.packet = DA.data.packetFromRow(row, DA.session.currentUser);
            navigate('analyzer-packet');
          }
        });
      }
    },

    'customer-details': {
      render: function () {
        return DA.pages.CustomerDetailsPage({
          onBack: function () { navigate('packets'); },
          onSourceData: function (input) {
            current.packet = DA.data.buildPacket(input, DA.session.currentUser);
            navigate('create-scenarios', { showSourcingDialog: true });
          }
        });
      }
    },

    'create-scenarios': {
      render: function (params) {
        return DA.pages.CreateScenariosPage({
          packet: current.packet,
          showSourcingDialog: params.showSourcingDialog,
          onBack: function () { navigate('customer-details'); },
          onOpenAccounts: function (bid, scenario) {
            navigate('account-association', { bid: bid, scenario: scenario });
          },
          onProceed: function () {
            // Reaching the Analyzer Packet page is what makes a packet real
            // enough to list -- add it once, so it shows under My Analyzers
            // from here on without duplicating on a repeat visit.
            var alreadyListed = current.packet && DA.data.analyzerPackets.some(function (row) {
              return row.packetId === current.packet.packetId;
            });
            if (current.packet && !alreadyListed) {
              DA.data.analyzerPackets.unshift(
                DA.data.summarizePacket(current.packet, DA.session.currentUser)
              );
            }
            navigate('analyzer-packet');
          }
        });
      }
    },

    'analyzer-packet': {
      header: function () {
        return { backLink: { label: 'Back to My Analyzers', onClick: function () { navigate('packets'); } } };
      },
      render: function () {
        return DA.pages.AnalyzerPacketPage({
          packet: current.packet,
          onBack: function () { navigate('create-scenarios'); },
          onExit: function () { navigate('packets'); }
        });
      }
    },

    'account-association': {
      header: function () {
        return { backLink: { label: 'Back to My Analyzers', onClick: function () { navigate('packets'); } } };
      },
      render: function (params) {
        return DA.pages.AccountAssociationPage({
          bid: params.bid,
          scenario: params.scenario,
          packet: current.packet,
          onBack: function () { navigate('create-scenarios'); }
        });
      }
    },

    'activity-log': {
      // Global, like the style guide: it returns to whichever screen it
      // was opened from.
      render: function () {
        return DA.pages.ActivityLogPage({ onBack: function () { navigate(returnViewName); } });
      }
    },

    'style-guide': {
      // Reachable from the header on any screen, so it returns to whichever
      // one that was rather than always landing back on the packets list.
      render: function () {
        return DA.pages.StyleGuidePage({ onBack: function () { navigate(lastViewName); } });
      }
    }
  };

  // The view style-guide should return to -- not itself, so revisiting the
  // style guide from the style guide (unlikely, but a stray click away)
  // doesn't get stuck pointing at its own route.
  var lastViewName = 'packets';
  // Where the Activity Log's Back goes: the last screen in the main flow.
  var returnViewName = 'packets';

  function navigate(name, params) {
    var view = views[name] || views.packets;
    if (name !== 'style-guide') lastViewName = name;
    if (name !== 'style-guide' && name !== 'activity-log') returnViewName = name;
    var header = view.header ? view.header() : {};

    DA.dom.clear(headerSlot).appendChild(
      DA.components.AppHeader({
        productName: 'Digital Analyzer',
        user: DA.session.currentUser,
        backLink: header.backLink,
        current: name
      })
    );

    DA.dom.clear(viewport).appendChild(view.render(params || {}));
    viewport.scrollTop = 0;
    var page = viewport.querySelector('.page');
    if (page) page.scrollTop = 0;
  }

  function mount() {
    var root = document.getElementById('app');
    if (!root) return;

    DA.dom.clear(root).appendChild(
      el('div', { className: 'app-shell' }, [headerSlot, viewport, DA.components.AppFooter()])
    );
    navigate('packets');
  }

  DA.app = { navigate: navigate };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount);
  } else {
    mount();
  }
})(window.DA);
