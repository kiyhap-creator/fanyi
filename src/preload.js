const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("translator", {
  readSettings: () => ipcRenderer.invoke("settings:read"),
  writeSettings: (settings) => ipcRenderer.invoke("settings:write", settings),
  translate: (payload) => ipcRenderer.invoke("translate", payload),
  copy: (text) => ipcRenderer.invoke("clipboard:write", text),
  captureScreen: () => ipcRenderer.invoke("screen:capture")
});
