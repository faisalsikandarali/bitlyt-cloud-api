import electron from "electron";
import type { BrowserWindow as BrowserWindowType } from "electron";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { createServer } from "../server/app.js";

const { app, BrowserWindow, ipcMain } = electron;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow: BrowserWindowType | null = null;
let fastifyApp: any = null;

// Determine base working directory (packaged app vs dev)
const isPackaged = app.isPackaged;
const appRoot = isPackaged
  ? path.join(process.resourcesPath, "app.asar")
  : process.cwd();

// Start embedded Fastify Server inside Electron
async function startServer() {
  try {
    const PORT = 8787;
    const HOST = "0.0.0.0";
    
    // Set cwd so sqlite storage / public folders resolve properly
    if (isPackaged) {
      // In production, read bundled assets from app.asar and write runtime data to userData
      process.env.BITLYT_APP_ROOT = path.join(process.resourcesPath, "app.asar");
      process.env.BITLYT_DATA_DIR = app.getPath("userData");
      const userStorage = path.join(app.getPath("userData"), "storage");
      if (!fs.existsSync(userStorage)) {
        fs.mkdirSync(userStorage, { recursive: true });
      }
    }

    fastifyApp = await createServer();
    await fastifyApp.listen({ port: PORT, host: HOST });
    console.log(`[BitLyt] Embedded Server running on http://127.0.0.1:${PORT}`);
  } catch (err) {
    console.error("[BitLyt] Fastify start error:", err);
  }
}

function createWindow() {
  const iconPath = isPackaged
    ? path.join(appRoot, "build/icon.ico")
    : path.resolve(process.cwd(), "build/icon.ico");

  mainWindow = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 950,
    minHeight: 680,
    title: "BitLyt Print — Shopkeeper Control Center",
    backgroundColor: "#FBF9F5",
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
      plugins: true,
    },
  });

  // Check multiple potential UI paths to ensure it always loads
  const possibleUiPaths = [
    path.join(__dirname, "../../electron/ui/index.html"),
    path.join(__dirname, "../electron/ui/index.html"),
    path.join(process.resourcesPath || "", "app.asar/electron/ui/index.html"),
    path.resolve(process.cwd(), "electron/ui/index.html"),
  ];

  let loaded = false;
  for (const p of possibleUiPaths) {
    if (fs.existsSync(p)) {
      mainWindow.loadFile(p);
      loaded = true;
      console.log("[BitLyt] Loaded UI from:", p);
      break;
    }
  }

  if (!loaded) {
    // Fallback directly to local server URL
    mainWindow.loadURL("http://127.0.0.1:8787/portal/");
  }

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

// IPC Handlers
ipcMain.handle("app:version", () => app.getVersion());
ipcMain.handle("server:status", async () => {
  try {
    const res = await fetch("http://127.0.0.1:8787/api/health");
    return await res.json();
  } catch (err) {
    return { status: "offline", error: (err as Error).message };
  }
});

ipcMain.handle("docx:htmlToPdf", async (_event, htmlBody: string) => {
  const win = new BrowserWindow({
    show: false,
    webPreferences: { offscreen: true },
  });
  try {
    const fullHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
      body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 12pt; line-height: 1.5; color: #111827; margin: 0; padding: 0; }
      h1 { font-size: 20pt; margin: 0 0 10px; }
      h2 { font-size: 16pt; margin: 12px 0 8px; }
      h3 { font-size: 13pt; margin: 10px 0 6px; }
      p { margin: 0 0 8px; }
      table { width: 100%; border-collapse: collapse; margin: 10px 0; }
      td, th { border: 1px solid #CBD5E1; padding: 6px 8px; vertical-align: top; }
    </style></head><body>${htmlBody || ""}</body></html>`;

    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(fullHtml)}`);
    const pdfBuffer = await win.webContents.printToPDF({
      pageSize: "A4",
      printBackground: true,
      margins: { top: 0.55, bottom: 0.55, left: 0.55, right: 0.55 },
    });
    return { success: true, pdfBase64: pdfBuffer.toString("base64") };
  } catch (err) {
    return { success: false, error: (err as Error).message };
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
});

app.whenReady().then(async () => {
  // 1. Start backend server first
  await startServer();

  // 2. Open desktop window
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("window-all-closed", async () => {
  if (fastifyApp) {
    try { await fastifyApp.close(); } catch { /* ignore */ }
  }
  if (process.platform !== "darwin") {
    app.quit();
  }
});
