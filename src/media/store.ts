import crypto from "node:crypto";
import { createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { isDbAvailable } from "../infra/db.js";
import { SafeOpenError, readLocalFileSafely } from "../infra/fs-safe.js";
import { resolvePinnedHostname } from "../infra/net/ssrf.js";
import { resolveConfigDir } from "../utils.js";
import { detectMime, extensionForMime } from "./mime.js";

const MEDIA_PATH_PREFIX = "media://";
const RAILWAY_MEDIA_DIR = MEDIA_PATH_PREFIX;
const resolveMediaDir = () =>
  isDbAvailable() ? RAILWAY_MEDIA_DIR : path.join(resolveConfigDir(), "media");
export const MEDIA_MAX_BYTES = 5 * 1024 * 1024; // 5MB default
const MAX_BYTES = MEDIA_MAX_BYTES;
const DEFAULT_TTL_MS = 2 * 60 * 1000; // 2 minutes
// Files are intentionally readable by non-owner UIDs so Docker sandbox containers can access
// inbound media. The containing state/media directories remain 0o700, which is the trust boundary.
const MEDIA_FILE_MODE = 0o644;

type InMemoryMediaEntry = {
  id: string;
  key: string;
  buffer: Buffer;
  size: number;
  contentType?: string;
  createdAtMs: number;
};

const inMemoryMedia = new Map<string, InMemoryMediaEntry>();
let inMemoryCleanupTimer: NodeJS.Timeout | null = null;

export type InMemoryMediaLookup =
  | { status: "ok"; entry: InMemoryMediaEntry }
  | { status: "expired" }
  | { status: "missing" };

function normalizeMediaSubdir(subdir: string): string {
  const trimmed = subdir.trim();
  if (!trimmed) {
    return "";
  }
  const segments = trimmed
    .split(/[\\/]+/)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0 && segment !== "." && segment !== "..");
  return segments.join("/");
}

function mediaKeyFor(id: string, subdir: string): string {
  const normalized = normalizeMediaSubdir(subdir);
  return normalized ? `${normalized}/${id}` : id;
}

function mediaPathForKey(key: string): string {
  return `${MEDIA_PATH_PREFIX}${key}`;
}

function parseMediaPathKey(mediaPath: string): string | null {
  if (!isInMemoryMediaPath(mediaPath)) {
    return null;
  }
  const raw = mediaPath.slice(MEDIA_PATH_PREFIX.length).replace(/^\/+/, "").trim();
  if (!raw) {
    return null;
  }
  const segments = raw.split("/").filter(Boolean);
  if (segments.some((segment) => segment === "." || segment === "..")) {
    return null;
  }
  return segments.join("/");
}

function pruneInMemoryMedia(now: number, ttlMs: number): void {
  for (const [key, entry] of inMemoryMedia) {
    if (now - entry.createdAtMs > ttlMs) {
      inMemoryMedia.delete(key);
    }
  }
}

function ensureInMemoryCleanupTimer(): void {
  if (inMemoryCleanupTimer) {
    return;
  }
  const intervalMs = Math.max(1_000, Math.floor(DEFAULT_TTL_MS / 2));
  inMemoryCleanupTimer = setInterval(() => {
    pruneInMemoryMedia(Date.now(), DEFAULT_TTL_MS);
  }, intervalMs);
  inMemoryCleanupTimer.unref();
}

function saveInMemoryMedia(params: {
  id: string;
  subdir: string;
  buffer: Buffer;
  size: number;
  contentType?: string;
}): SavedMedia {
  ensureInMemoryCleanupTimer();
  const key = mediaKeyFor(params.id, params.subdir);
  inMemoryMedia.set(key, {
    id: params.id,
    key,
    buffer: params.buffer,
    size: params.size,
    contentType: params.contentType,
    createdAtMs: Date.now(),
  });
  return {
    id: params.id,
    path: mediaPathForKey(key),
    size: params.size,
    contentType: params.contentType,
  };
}

function lookupInMemoryMediaByKey(key: string, ttlMs = DEFAULT_TTL_MS): InMemoryMediaLookup {
  const entry = inMemoryMedia.get(key);
  if (!entry) {
    return { status: "missing" };
  }
  if (Date.now() - entry.createdAtMs > ttlMs) {
    inMemoryMedia.delete(key);
    return { status: "expired" };
  }
  return { status: "ok", entry };
}

export function isInMemoryMediaPath(mediaPath: string): boolean {
  return mediaPath.startsWith(MEDIA_PATH_PREFIX);
}

export function lookupInMemoryMediaByPath(
  mediaPath: string,
  ttlMs = DEFAULT_TTL_MS,
): InMemoryMediaLookup {
  const key = parseMediaPathKey(mediaPath);
  if (!key) {
    return { status: "missing" };
  }
  return lookupInMemoryMediaByKey(key, ttlMs);
}

export function lookupInMemoryMediaById(id: string, ttlMs = DEFAULT_TTL_MS): InMemoryMediaLookup {
  return lookupInMemoryMediaByKey(id, ttlMs);
}

type RequestImpl = typeof httpRequest;
type ResolvePinnedHostnameImpl = typeof resolvePinnedHostname;

const defaultHttpRequestImpl: RequestImpl = httpRequest;
const defaultHttpsRequestImpl: RequestImpl = httpsRequest;
const defaultResolvePinnedHostnameImpl: ResolvePinnedHostnameImpl = resolvePinnedHostname;

let httpRequestImpl: RequestImpl = defaultHttpRequestImpl;
let httpsRequestImpl: RequestImpl = defaultHttpsRequestImpl;
let resolvePinnedHostnameImpl: ResolvePinnedHostnameImpl = defaultResolvePinnedHostnameImpl;

export function setMediaStoreNetworkDepsForTest(deps?: {
  httpRequest?: RequestImpl;
  httpsRequest?: RequestImpl;
  resolvePinnedHostname?: ResolvePinnedHostnameImpl;
}): void {
  httpRequestImpl = deps?.httpRequest ?? defaultHttpRequestImpl;
  httpsRequestImpl = deps?.httpsRequest ?? defaultHttpsRequestImpl;
  resolvePinnedHostnameImpl = deps?.resolvePinnedHostname ?? defaultResolvePinnedHostnameImpl;
}

/**
 * Sanitize a filename for cross-platform safety.
 * Removes chars unsafe on Windows/SharePoint/all platforms.
 * Keeps: alphanumeric, dots, hyphens, underscores, Unicode letters/numbers.
 */
function sanitizeFilename(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) {
    return "";
  }
  const sanitized = trimmed.replace(/[^\p{L}\p{N}._-]+/gu, "_");
  // Collapse multiple underscores, trim leading/trailing, limit length
  return sanitized.replace(/_+/g, "_").replace(/^_|_$/g, "").slice(0, 60);
}

/**
 * Extract original filename from path if it matches the embedded format.
 * Pattern: {original}---{uuid}.{ext} → returns "{original}.{ext}"
 * Falls back to basename if no pattern match, or "file.bin" if empty.
 */
export function extractOriginalFilename(filePath: string): string {
  const basename = path.basename(filePath);
  if (!basename) {
    return "file.bin";
  } // Fallback for empty input

  const ext = path.extname(basename);
  const nameWithoutExt = path.basename(basename, ext);

  // Check for ---{uuid} pattern (36 chars: 8-4-4-4-12 with hyphens)
  const match = nameWithoutExt.match(
    /^(.+)---[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i,
  );
  if (match?.[1]) {
    return `${match[1]}${ext}`;
  }

  return basename; // Fallback: use as-is
}

export function getMediaDir() {
  return resolveMediaDir();
}

export async function ensureMediaDir() {
  const mediaDir = resolveMediaDir();
  if (isDbAvailable()) {
    return mediaDir;
  }
  await fs.mkdir(mediaDir, { recursive: true, mode: 0o700 });
  return mediaDir;
}

export async function cleanOldMedia(ttlMs = DEFAULT_TTL_MS) {
  if (isDbAvailable()) {
    pruneInMemoryMedia(Date.now(), ttlMs);
    return;
  }

  const mediaDir = await ensureMediaDir();
  const entries = await fs.readdir(mediaDir).catch(() => []);
  const now = Date.now();
  const removeExpiredFilesInDir = async (dir: string) => {
    const dirEntries = await fs.readdir(dir).catch(() => []);
    await Promise.all(
      dirEntries.map(async (entry) => {
        const full = path.join(dir, entry);
        const stat = await fs.stat(full).catch(() => null);
        if (!stat || !stat.isFile()) {
          return;
        }
        if (now - stat.mtimeMs > ttlMs) {
          await fs.rm(full).catch(() => {});
        }
      }),
    );
  };

  await Promise.all(
    entries.map(async (file) => {
      const full = path.join(mediaDir, file);
      const stat = await fs.stat(full).catch(() => null);
      if (!stat) {
        return;
      }
      if (stat.isDirectory()) {
        await removeExpiredFilesInDir(full);
        return;
      }
      if (stat.isFile() && now - stat.mtimeMs > ttlMs) {
        await fs.rm(full).catch(() => {});
      }
    }),
  );
}

function looksLikeUrl(src: string) {
  return /^https?:\/\//i.test(src);
}

/**
 * Download media to memory while capturing the first few KB for mime sniffing.
 */
async function downloadToBuffer(
  url: string,
  headers?: Record<string, string>,
  maxRedirects = 5,
): Promise<{ headerMime?: string; sniffBuffer: Buffer; size: number; buffer: Buffer }> {
  return await new Promise((resolve, reject) => {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch {
      reject(new Error("Invalid URL"));
      return;
    }
    if (!["http:", "https:"].includes(parsedUrl.protocol)) {
      reject(new Error(`Invalid URL protocol: ${parsedUrl.protocol}. Only HTTP/HTTPS allowed.`));
      return;
    }
    const requestImpl = parsedUrl.protocol === "https:" ? httpsRequestImpl : httpRequestImpl;
    resolvePinnedHostnameImpl(parsedUrl.hostname)
      .then((pinned) => {
        const req = requestImpl(parsedUrl, { headers, lookup: pinned.lookup }, (res) => {
          if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400) {
            const location = res.headers.location;
            if (!location || maxRedirects <= 0) {
              reject(new Error(`Redirect loop or missing Location header`));
              return;
            }
            const redirectUrl = new URL(location, url).href;
            resolve(downloadToBuffer(redirectUrl, headers, maxRedirects - 1));
            return;
          }
          if (!res.statusCode || res.statusCode >= 400) {
            reject(new Error(`HTTP ${res.statusCode ?? "?"} downloading media`));
            return;
          }

          let total = 0;
          const chunks: Buffer[] = [];
          const sniffChunks: Buffer[] = [];
          let sniffLen = 0;

          res.on("data", (chunk: Buffer) => {
            total += chunk.length;
            if (total > MAX_BYTES) {
              req.destroy(new Error("Media exceeds 5MB limit"));
              return;
            }
            chunks.push(chunk);
            if (sniffLen < 16384) {
              sniffChunks.push(chunk);
              sniffLen += chunk.length;
            }
          });

          res.once("error", reject);
          res.once("end", () => {
            const sniffBuffer = Buffer.concat(sniffChunks, Math.min(sniffLen, 16384));
            const rawHeader = res.headers["content-type"];
            const headerMime = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
            resolve({
              headerMime,
              sniffBuffer,
              size: total,
              buffer: Buffer.concat(chunks, total),
            });
          });
        });
        req.once("error", reject);
        req.end();
      })
      .catch(reject);
  });
}

/**
 * Download media to disk while capturing the first few KB for mime sniffing.
 */
async function downloadToFile(
  url: string,
  dest: string,
  headers?: Record<string, string>,
  maxRedirects = 5,
): Promise<{ headerMime?: string; sniffBuffer: Buffer; size: number }> {
  return await new Promise((resolve, reject) => {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch {
      reject(new Error("Invalid URL"));
      return;
    }
    if (!["http:", "https:"].includes(parsedUrl.protocol)) {
      reject(new Error(`Invalid URL protocol: ${parsedUrl.protocol}. Only HTTP/HTTPS allowed.`));
      return;
    }
    const requestImpl = parsedUrl.protocol === "https:" ? httpsRequestImpl : httpRequestImpl;
    resolvePinnedHostnameImpl(parsedUrl.hostname)
      .then((pinned) => {
        const req = requestImpl(parsedUrl, { headers, lookup: pinned.lookup }, (res) => {
          // Follow redirects
          if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400) {
            const location = res.headers.location;
            if (!location || maxRedirects <= 0) {
              reject(new Error(`Redirect loop or missing Location header`));
              return;
            }
            const redirectUrl = new URL(location, url).href;
            resolve(downloadToFile(redirectUrl, dest, headers, maxRedirects - 1));
            return;
          }
          if (!res.statusCode || res.statusCode >= 400) {
            reject(new Error(`HTTP ${res.statusCode ?? "?"} downloading media`));
            return;
          }
          let total = 0;
          const sniffChunks: Buffer[] = [];
          let sniffLen = 0;
          const out = createWriteStream(dest, { mode: MEDIA_FILE_MODE });
          res.on("data", (chunk: Buffer) => {
            total += chunk.length;
            if (sniffLen < 16384) {
              sniffChunks.push(chunk);
              sniffLen += chunk.length;
            }
            if (total > MAX_BYTES) {
              req.destroy(new Error("Media exceeds 5MB limit"));
            }
          });
          pipeline(res, out)
            .then(() => {
              const sniffBuffer = Buffer.concat(sniffChunks, Math.min(sniffLen, 16384));
              const rawHeader = res.headers["content-type"];
              const headerMime = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
              resolve({
                headerMime,
                sniffBuffer,
                size: total,
              });
            })
            .catch(reject);
        });
        req.on("error", reject);
        req.end();
      })
      .catch(reject);
  });
}

export type SavedMedia = {
  id: string;
  path: string;
  size: number;
  contentType?: string;
};

export type SaveMediaSourceErrorCode =
  | "invalid-path"
  | "not-found"
  | "not-file"
  | "path-mismatch"
  | "too-large";

export class SaveMediaSourceError extends Error {
  code: SaveMediaSourceErrorCode;

  constructor(code: SaveMediaSourceErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
    this.name = "SaveMediaSourceError";
  }
}

function toSaveMediaSourceError(err: SafeOpenError): SaveMediaSourceError {
  switch (err.code) {
    case "symlink":
      return new SaveMediaSourceError("invalid-path", "Media path must not be a symlink", {
        cause: err,
      });
    case "not-file":
      return new SaveMediaSourceError("not-file", "Media path is not a file", { cause: err });
    case "path-mismatch":
      return new SaveMediaSourceError("path-mismatch", "Media path changed during read", {
        cause: err,
      });
    case "too-large":
      return new SaveMediaSourceError("too-large", "Media exceeds 5MB limit", { cause: err });
    case "not-found":
      return new SaveMediaSourceError("not-found", "Media path does not exist", { cause: err });
    case "outside-workspace":
      return new SaveMediaSourceError("invalid-path", "Media path is outside workspace root", {
        cause: err,
      });
    case "invalid-path":
    default:
      return new SaveMediaSourceError("invalid-path", "Media path is not safe to read", {
        cause: err,
      });
  }
}

export async function saveMediaSource(
  source: string,
  headers?: Record<string, string>,
  subdir = "",
): Promise<SavedMedia> {
  const railwayMode = isDbAvailable();
  const normalizedSubdir = normalizeMediaSubdir(subdir);
  const baseDir = resolveMediaDir();
  const dir = normalizedSubdir ? path.join(baseDir, normalizedSubdir) : baseDir;
  if (!railwayMode) {
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  }
  await cleanOldMedia();
  const baseId = crypto.randomUUID();
  if (looksLikeUrl(source)) {
    if (railwayMode) {
      const { headerMime, sniffBuffer, size, buffer } = await downloadToBuffer(source, headers);
      const mime = await detectMime({
        buffer: sniffBuffer,
        headerMime,
        filePath: source,
      });
      const ext = extensionForMime(mime) ?? path.extname(new URL(source).pathname);
      const id = ext ? `${baseId}${ext}` : baseId;
      return saveInMemoryMedia({
        id,
        subdir: normalizedSubdir,
        buffer,
        size,
        contentType: mime,
      });
    }

    const tempDest = path.join(dir, `${baseId}.tmp`);
    const { headerMime, sniffBuffer, size } = await downloadToFile(source, tempDest, headers);
    const mime = await detectMime({
      buffer: sniffBuffer,
      headerMime,
      filePath: source,
    });
    const ext = extensionForMime(mime) ?? path.extname(new URL(source).pathname);
    const id = ext ? `${baseId}${ext}` : baseId;
    const finalDest = path.join(dir, id);
    await fs.rename(tempDest, finalDest);
    return { id, path: finalDest, size, contentType: mime };
  }
  // local path
  try {
    const { buffer, stat } = await readLocalFileSafely({ filePath: source, maxBytes: MAX_BYTES });
    const mime = await detectMime({ buffer, filePath: source });
    const ext = extensionForMime(mime) ?? path.extname(source);
    const id = ext ? `${baseId}${ext}` : baseId;
    if (railwayMode) {
      return saveInMemoryMedia({
        id,
        subdir: normalizedSubdir,
        buffer,
        size: stat.size,
        contentType: mime,
      });
    }
    const dest = path.join(dir, id);
    await fs.writeFile(dest, buffer, { mode: MEDIA_FILE_MODE });
    return { id, path: dest, size: stat.size, contentType: mime };
  } catch (err) {
    if (err instanceof SafeOpenError) {
      throw toSaveMediaSourceError(err);
    }
    throw err;
  }
}

export async function saveMediaBuffer(
  buffer: Buffer,
  contentType?: string,
  subdir = "inbound",
  maxBytes = MAX_BYTES,
  originalFilename?: string,
): Promise<SavedMedia> {
  if (buffer.byteLength > maxBytes) {
    throw new Error(`Media exceeds ${(maxBytes / (1024 * 1024)).toFixed(0)}MB limit`);
  }
  const railwayMode = isDbAvailable();
  const normalizedSubdir = normalizeMediaSubdir(subdir);
  const dir = path.join(resolveMediaDir(), normalizedSubdir);
  if (!railwayMode) {
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  }
  await cleanOldMedia();
  const uuid = crypto.randomUUID();
  const headerExt = extensionForMime(contentType?.split(";")[0]?.trim() ?? undefined);
  const mime = await detectMime({ buffer, headerMime: contentType });
  const ext = headerExt ?? extensionForMime(mime) ?? "";

  let id: string;
  if (originalFilename) {
    // Embed original name: {sanitized}---{uuid}.ext
    const base = path.parse(originalFilename).name;
    const sanitized = sanitizeFilename(base);
    id = sanitized ? `${sanitized}---${uuid}${ext}` : `${uuid}${ext}`;
  } else {
    // Legacy: just UUID
    id = ext ? `${uuid}${ext}` : uuid;
  }

  if (railwayMode) {
    return saveInMemoryMedia({
      id,
      subdir: normalizedSubdir,
      buffer,
      size: buffer.byteLength,
      contentType: mime,
    });
  }

  const dest = path.join(dir, id);
  await fs.writeFile(dest, buffer, { mode: MEDIA_FILE_MODE });
  return { id, path: dest, size: buffer.byteLength, contentType: mime };
}
