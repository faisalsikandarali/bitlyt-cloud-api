import path from "path";

/**
 * Returns the root directory for bundled read-only assets (public/, schema.sql, templates/).
 * Inside packaged Electron (.exe), this points to app.asar; in dev, process.cwd().
 */
export function getAppRoot(): string {
  return process.env.BITLYT_APP_ROOT || process.cwd();
}

/**
 * Returns the writable storage directory (SQLite DB, uploaded jobs, license, cloud session).
 * Inside packaged Electron (.exe), this points to %APPDATA%/<app>/storage; in dev, ./storage.
 */
export function getStorageDir(): string {
  return path.join(process.env.BITLYT_DATA_DIR || process.cwd(), "storage");
}
