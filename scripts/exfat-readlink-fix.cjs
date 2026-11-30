// Preloaded via NODE_OPTIONS (see เปิดระบบ.bat / ติดตั้งครั้งแรก.bat).
// On exFAT drives, newer Node reports EISDIR when readlink() is called on a regular file;
// webpack/Next expect EINVAL ("not a symlink") and abort the build/server. Remap the code.
const fs = require("fs");
const remap = (e) => {
  if (e && e.code === "EISDIR" && e.syscall === "readlink") e.code = "EINVAL";
  return e;
};
const origSync = fs.readlinkSync;
fs.readlinkSync = function (...a) {
  try { return origSync.apply(this, a); } catch (e) { throw remap(e); }
};
const orig = fs.readlink;
fs.readlink = function (p, o, cb) {
  if (typeof o === "function") { cb = o; o = undefined; }
  return orig.call(this, p, o, (e, r) => cb(remap(e), r));
};
const origP = fs.promises.readlink;
fs.promises.readlink = function (...a) {
  return origP.apply(this, a).catch((e) => { throw remap(e); });
};
