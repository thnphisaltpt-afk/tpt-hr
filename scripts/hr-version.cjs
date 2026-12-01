// Prints the version of the program files in this folder (the first entry of src/lib/version.ts).
// เปิดระบบ.bat compares it with hr-runtime/prepared-version.txt to know when the installer must run first.
const fs = require("node:fs");
const path = require("node:path");
const src = fs.readFileSync(path.join(__dirname, "..", "src", "lib", "version.ts"), "utf8");
const m = /version:\s*"([^"]+)"/.exec(src);
process.stdout.write(m ? m[1] : "unknown");
