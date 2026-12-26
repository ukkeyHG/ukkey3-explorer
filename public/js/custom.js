/* ==========================================================================
   ukkey3 Dark Cyber Custom Script for eIquidus v1.103.0
   Shared across UkkeyCoin (:8888) and KotaX Core (:8889) explorers.
   - Configures Chart.js v4 global defaults for dark canvas readability.
   - Adds Portal & ukkey3 Pool quick links to both side and top menus.
   ========================================================================== */

$(document).ready(function () {
  // 1. Dark Cyber Chart.js v4 defaults (runs before layout.pug / richlist.pug chart init)
  if (typeof Chart !== 'undefined' && Chart.defaults) {
    Chart.defaults.color = '#8b9bb0';
    Chart.defaults.borderColor = 'rgba(148, 163, 184, 0.12)';

    if (Chart.defaults.font) {
      Chart.defaults.font.family = "'JetBrains Mono', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    }

    if (Chart.defaults.elements && Chart.defaults.elements.arc) {
      Chart.defaults.elements.arc.borderColor = '#0c1222';
      Chart.defaults.elements.arc.borderWidth = 2;
    }

    if (Chart.defaults.plugins && Chart.defaults.plugins.tooltip) {
      Chart.defaults.plugins.tooltip.backgroundColor = 'rgba(7, 11, 20, 0.94)';
      Chart.defaults.plugins.tooltip.titleColor = '#e2e8f0';
      Chart.defaults.plugins.tooltip.bodyColor = '#cdd6e2';
      Chart.defaults.plugins.tooltip.borderColor = 'rgba(79, 179, 200, 0.35)';
      Chart.defaults.plugins.tooltip.borderWidth = 1;
      Chart.defaults.plugins.tooltip.padding = 10;
    }

    if (
      Chart.defaults.plugins &&
      Chart.defaults.plugins.legend &&
      Chart.defaults.plugins.legend.labels
    ) {
      Chart.defaults.plugins.legend.labels.color = '#cdd6e2';
    }
  }

  // 2. Append Explorer Portal & ukkey3 Pool quick-navigation items
  var host = window.location.hostname || 'explorer.ukkey3.space';
  var portalUrl = window.location.protocol + '//' + host + '/';
  var poolUrl = 'https://pool.ukkey3.space/';

  var $sideNav = $('div#side-nav-bar ul.navbar-nav');
  if ($sideNav.length > 0 && $('#ukkey3-portal-nav').length === 0) {
    $sideNav.append(
      '<li id="ukkey3-portal-nav" class="nav-item" alt="Explorer Portal" title="Explorer Portal" data-bs-toggle="tooltip" data-bs-placement="right">' +
        '<a class="nav-link" href="' + portalUrl + '">' +
          '<span class="nav-icon fa-solid fa-table-cells-large"></span>' +
          '<span class="margin-left-5">Portal</span>' +
        '</a>' +
      '</li>' +
      '<li id="ukkey3-pool-nav" class="nav-item" alt="ukkey3 Pool" title="ukkey3 Pool" data-bs-toggle="tooltip" data-bs-placement="right">' +
        '<a class="nav-link" href="' + poolUrl + '" target="_blank" rel="noopener noreferrer">' +
          '<span class="nav-icon fa-solid fa-bolt"></span>' +
          '<span class="margin-left-5">ukkey3 Pool</span>' +
        '</a>' +
      '</li>'
    );
  } else {
    var $topNav = $('div#navbar-collapse ul.navbar-nav').first();
    if ($topNav.length > 0 && $('#ukkey3-portal-nav').length === 0) {
      $topNav.append(
        '<li id="ukkey3-portal-nav" class="nav-item">' +
          '<a class="nav-link" href="' + portalUrl + '">' +
            '<span class="fa-solid fa-table-cells-large"></span>' +
            '<span class="margin-left-5">Portal</span>' +
          '</a>' +
        '</li>' +
        '<li id="ukkey3-pool-nav" class="nav-item">' +
          '<a class="nav-link" href="' + poolUrl + '" target="_blank" rel="noopener noreferrer">' +
            '<span class="fa-solid fa-bolt"></span>' +
            '<span class="margin-left-5">ukkey3 Pool</span>' +
          '</a>' +
        '</li>'
      );
    }
  }
});
