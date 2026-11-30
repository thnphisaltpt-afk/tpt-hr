import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { invalid } from "./errors";

/**
 * Local-disk file storage (SRS 1.4). Swap these three functions for an S3-compatible client
 * to move files off the app server; callers only see storage keys.
 */
export const uploadRoot = () => path.resolve(process.env.UPLOAD_DIR ?? "./uploads");
const root = uploadRoot;

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** Allowed types, identified by file signature — the client-supplied MIME type is not trusted (SRS 21.3). */
const SIGNATURES: { mime: string; ext: string; test: (b: Buffer) => boolean }[] = [
  { mime: "image/jpeg", ext: "jpg", test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: "image/png", ext: "png", test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: "image/webp", ext: "webp", test: (b) => b.subarray(0, 4).toString("ascii") === "RIFF" && b.subarray(8, 12).toString("ascii") === "WEBP" },
  { mime: "application/pdf", ext: "pdf", test: (b) => b.subarray(0, 5).toString("ascii") === "%PDF-" },
];

export function detectFileType(bytes: Buffer) {
  return SIGNATURES.find((s) => s.test(bytes)) ?? null;
}

export async function saveFile(bytes: Buffer, opts: { imagesOnly?: boolean } = {}) {
  if (bytes.length === 0) throw invalid("ไฟล์ว่างเปล่า");
  if (bytes.length > MAX_UPLOAD_BYTES) throw invalid("ไฟล์มีขนาดเกิน 10 MB");
  const type = detectFileType(bytes);
  if (!type || (opts.imagesOnly && !type.mime.startsWith("image/"))) {
    throw invalid(opts.imagesOnly ? "รองรับเฉพาะรูปภาพ JPG, PNG หรือ WEBP" : "รองรับเฉพาะไฟล์ JPG, PNG, WEBP หรือ PDF");
  }
  const now = new Date();
  const key = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${randomUUID()}.${type.ext}`;
  const full = path.join(root(), key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, bytes);
  return { storageKey: key, mimeType: type.mime, sizeBytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
}

function resolveKey(key: string) {
  const full = path.resolve(root(), key);
  if (!full.startsWith(root() + path.sep)) throw invalid("ตำแหน่งไฟล์ไม่ถูกต้อง"); // no path traversal
  return full;
}

export const readStoredFile = (key: string) => readFile(resolveKey(key));
export const deleteStoredFile = (key: string) => unlink(resolveKey(key)).catch(() => undefined);
