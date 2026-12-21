// Material Web 2.5.0 — local bundle (public/md-bundle.js) with only the
// components this app uses; built by scripts/build-md.mjs. No CDN, so the CSP
// needs no third-party script hosts. The app keeps CSS fallbacks, so it stays
// usable if the bundle fails to load.
import("./md-bundle.js?v=18be6270")
  .then(function () {
    document.documentElement.classList.add("md-ready");
  })
  .catch(function () {});
