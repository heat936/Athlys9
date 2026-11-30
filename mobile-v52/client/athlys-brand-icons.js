(function (root) {
  "use strict";

  const names = Object.freeze({
    home:"house", overview:"house", team:"users", people:"users", schedule:"calendar-days",
    training:"dumbbell", messages:"messages-square", more:"ellipsis", settings:"settings",
    performance:"chart-no-axes-combined", quantum:"sparkles", goals:"target", notifications:"bell",
    profile:"user-round", questionnaires:"clipboard-list", videos:"film", library:"folder-open",
    equipment:"settings", competitions:"trophy", reports:"clipboard-list",
    integrations:"link-2", licenses:"clipboard-list", federation:"link-2", assistant:"sparkles"
  });

  root.athlysBrandIcon = function (key) {
    const name = Object.hasOwn(names, key) ? names[key] : "layout-dashboard";
    return '<svg class="athlys-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="/assets/brand/icons.svg#' + name + '"/></svg>';
  };
})(window);
