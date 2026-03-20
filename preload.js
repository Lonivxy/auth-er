const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("authErDesktop", {
  isDesktop: true,
  readAccounts: () => ipcRenderer.invoke("accounts:read"),
  writeAccounts: (accounts) => ipcRenderer.invoke("accounts:write", accounts),
  saveBackup: (payload, defaultName) => ipcRenderer.invoke("dialog:saveBackup", payload, defaultName),
});
