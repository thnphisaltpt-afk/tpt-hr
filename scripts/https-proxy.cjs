/**
 * https for the LAN: phones only allow the camera (QR scanning) and GPS on https pages. This listens on
 * HR_HTTPS_PORT (3443) with the certificate made by https-setup.ps1 and passes every request to the web server on
 * HR_WEB_PORT (3020), streaming both ways. Plain Node, no packages. Started by เปิดระบบ.bat when the certificate exists.
 */
const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");
const path = require("node:path");

const runtime = process.env.HR_RUNTIME || path.join(__dirname, "..", "hr-runtime");
const pfx = fs.readFileSync(path.join(runtime, "https.pfx"));
const passphrase = fs.readFileSync(path.join(runtime, "https.pass"), "utf8").trim();
const target = Number(process.env.HR_WEB_PORT || 3020);
const port = Number(process.env.HR_HTTPS_PORT || 3443);

const server = https.createServer({ pfx, passphrase }, (req, res) => {
  const headers = { ...req.headers, "x-forwarded-proto": "https", "x-forwarded-for": req.socket.remoteAddress || "" };
  const up = http.request({ host: "127.0.0.1", port: target, method: req.method, path: req.url, headers }, (r) => {
    res.writeHead(r.statusCode || 502, r.headers);
    r.pipe(res);
  });
  up.on("error", () => {
    if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
    res.end("ระบบ HR กำลังเริ่มทำงาน กรุณารอสักครู่แล้วโหลดหน้าใหม่");
  });
  req.pipe(up);
});
server.on("clientError", (_e, socket) => socket.destroy());
server.listen(port, "0.0.0.0", () => console.log(`https://0.0.0.0:${port} -> http://127.0.0.1:${target}  (Ctrl+C to stop)`));
