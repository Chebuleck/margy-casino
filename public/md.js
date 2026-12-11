// Material Web components (@material/web 2.5.0) via CDN, single bundle.
// Importing component files one by one would duplicate shared internal
// elements (md-elevation, md-focus-ring) and break the registry, so use all.js.
// The app keeps CSS fallbacks, so it stays usable if the CDN is unreachable.
import("https://esm.run/@material/web@2.5.0/all.js")
  .then(function () {
    document.documentElement.classList.add("md-ready");
  })
  .catch(function () {});
