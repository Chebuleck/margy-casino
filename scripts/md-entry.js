// Entry for scripts/build-md.mjs: only the Material Web components this app
// actually uses (md-* tags found in public/). Keeping the list explicit avoids
// shipping all.js (~every component) and keeps the CSP free of CDN hosts.
import "@material/web/button/filled-button.js";
import "@material/web/button/outlined-button.js";
import "@material/web/button/filled-tonal-button.js";
import "@material/web/button/text-button.js";
import "@material/web/iconbutton/icon-button.js";
import "@material/web/fab/fab.js";
import "@material/web/switch/switch.js";
import "@material/web/textfield/outlined-text-field.js";
