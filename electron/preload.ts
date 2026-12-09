import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("bitlyt", {
  getAppVersion: () => ipcRenderer.invoke("app:version"),
  getServerStatus: () => ipcRenderer.invoke("server:status"),
  renderHtmlToPdf: (html: string) => ipcRenderer.invoke("docx:htmlToPdf", html),
});
