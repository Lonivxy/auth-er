const { app, BrowserWindow, ipcMain, dialog } = require("electron");
const fs = require("node:fs/promises");
const path = require("node:path");

const ACCOUNTS_FILE = "accounts.json";

function getAccountsPath() {
  return path.join(app.getPath("userData"), ACCOUNTS_FILE);
}

async function readAccounts() {
  const filePath = getAccountsPath();
  try {
    const raw = await fs.readFile(filePath, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

async function writeAccounts(accounts) {
  const filePath = getAccountsPath();
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(accounts, null, 2), "utf8");
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1140,
    height: 840,
    minWidth: 920,
    minHeight: 660,
    backgroundColor: "#132438",
    autoHideMenuBar: true,
    icon: path.join(__dirname, "build", "icon.png"),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, "preload.js"),
    },
  });

  win.loadFile("index.html");
}

function registerIpc() {
  ipcMain.handle("accounts:read", async () => readAccounts());
  ipcMain.handle("accounts:write", async (_event, accounts) => {
    if (!Array.isArray(accounts)) {
      throw new Error("accounts must be an array");
    }
    await writeAccounts(accounts);
    return { ok: true };
  });

  ipcMain.handle("dialog:saveBackup", async (_event, payload, defaultName) => {
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: "导出备份",
      defaultPath: defaultName || "auth-er-backup.json",
      filters: [{ name: "JSON", extensions: ["json"] }],
      properties: ["createDirectory", "showOverwriteConfirmation"],
    });

    if (canceled || !filePath) {
      return { canceled: true };
    }

    await fs.writeFile(filePath, JSON.stringify(payload, null, 2), "utf8");
    return { ok: true, filePath };
  });
}

app.whenReady().then(() => {
  app.setAppUserModelId("com.auther.desktop");
  app.setAsDefaultProtocolClient("otpauth");
  registerIpc();
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
