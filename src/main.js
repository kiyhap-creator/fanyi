const { app, BrowserWindow, ipcMain, clipboard, globalShortcut, Tray, Menu, nativeImage, desktopCapturer } = require("electron");
const path = require("node:path");
const fs = require("node:fs/promises");
const { spawn } = require("node:child_process");
const http = require("node:http");

const CONFIG_FILE = "settings.json";
const HISTORY_FILE = "history.json";
const OFFLINE_PORT = 48731;

let mainWindow;
let tray;
let offlineProcess;

const defaultSettings = {
  defaultEngine: "mymemory",
  sourceLang: "auto",
  targetLang: "zh",
  preferOffline: false,
  libretranslateUrl: "https://libretranslate.com",
  apiKeys: {
    deepl: "",
    azure: "",
    azureRegion: "",
    google: ""
  }
};

function userConfigPath() {
  return path.join(app.getPath("userData"), CONFIG_FILE);
}

function userHistoryPath() {
  return path.join(app.getPath("userData"), HISTORY_FILE);
}

async function readSettings() {
  try {
    const raw = await fs.readFile(userConfigPath(), "utf8");
    return mergeSettings(JSON.parse(raw));
  } catch {
    return defaultSettings;
  }
}

function mergeSettings(settings) {
  const merged = {
    ...defaultSettings,
    ...settings,
    apiKeys: {
      ...defaultSettings.apiKeys,
      ...(settings.apiKeys || {})
    }
  };
  if (
    (merged.defaultEngine === "libretranslate" && merged.libretranslateUrl === "https://libretranslate.com") ||
    merged.defaultEngine === "googleweb"
  ) {
    merged.defaultEngine = "mymemory";
  }
  return merged;
}

async function writeSettings(settings) {
  const merged = mergeSettings(settings);
  await fs.mkdir(app.getPath("userData"), { recursive: true });
  await fs.writeFile(userConfigPath(), JSON.stringify(merged, null, 2), "utf8");
  return merged;
}

async function readHistory() {
  try {
    const raw = await fs.readFile(userHistoryPath(), "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeHistory(history) {
  const saved = history.slice(0, 200);
  await fs.mkdir(app.getPath("userData"), { recursive: true });
  await fs.writeFile(userHistoryPath(), JSON.stringify(saved, null, 2), "utf8");
  return saved;
}

async function addHistoryEntry(entry) {
  const history = await readHistory();
  const sourceText = entry.sourceText.trim();
  const duplicateIndex = history.findIndex((item) =>
    item.sourceText === sourceText &&
    item.sourceLang === entry.sourceLang &&
    item.targetLang === entry.targetLang &&
    item.instruction === entry.instruction
  );
  const existing = duplicateIndex >= 0 ? history[duplicateIndex] : {};
  const nextEntry = {
    id: existing.id || `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    createdAt: existing.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    starred: Boolean(existing.starred),
    ...entry,
    sourceText
  };
  if (duplicateIndex >= 0) history.splice(duplicateIndex, 1);
  history.unshift(nextEntry);
  return writeHistory(history);
}

async function toggleHistoryStar(id) {
  const history = await readHistory();
  const next = history.map((item) =>
    item.id === id ? { ...item, starred: !item.starred, updatedAt: new Date().toISOString() } : item
  );
  await writeHistory(next);
  return next.find((item) => item.id === id);
}

async function deleteHistoryEntry(id) {
  const history = await readHistory();
  return writeHistory(history.filter((item) => item.id !== id));
}

async function clearUnstarredHistory() {
  const history = await readHistory();
  return writeHistory(history.filter((item) => item.starred));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 760,
    minWidth: 920,
    minHeight: 620,
    title: "翻译助手",
    backgroundColor: "#ffffff",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, "renderer", "index.html"));

  mainWindow.on("close", (event) => {
    if (!app.isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
}

function createTray() {
  const svg = encodeURIComponent(`
    <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32">
      <rect width="32" height="32" rx="7" fill="oklch(0.47 0.105 140)"/>
      <text x="16" y="21" text-anchor="middle" font-size="15" font-family="Arial" fill="white">译</text>
    </svg>
  `);
  const image = nativeImage.createFromDataURL(`data:image/svg+xml;charset=utf-8,${svg}`);
  tray = new Tray(image);
  tray.setToolTip("翻译助手");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "显示窗口", click: showMainWindow },
    { label: "退出", click: () => { app.isQuitting = true; app.quit(); } }
  ]));
  tray.on("double-click", showMainWindow);
}

function showMainWindow() {
  if (!mainWindow) return;
  mainWindow.show();
  mainWindow.focus();
}

async function translate(payload) {
  const settings = await readSettings();
  const engine = payload.engine || settings.defaultEngine;
  const request = {
    text: payload.text,
    sourceLang: payload.sourceLang || settings.sourceLang,
    targetLang: payload.targetLang || settings.targetLang,
    instruction: payload.instruction || "",
    settings
  };

  if (!request.text || !request.text.trim()) {
    throw new Error("请输入需要翻译的文本。");
  }
  if (request.sourceLang !== "auto" && request.sourceLang === request.targetLang) {
    return { engine, translatedText: request.text, note: "源语言和目标语言相同，已保留原文。" };
  }

  let result;
  if (engine === "googleweb") result = await translateGoogleWeb(request);
  else if (engine === "mymemory") result = await translateMyMemory(request);
  else if (engine === "deepl") result = await translateDeepL(request);
  else if (engine === "azure") result = await translateAzure(request);
  else if (engine === "google") result = await translateGoogle(request);
  else if (engine === "argos") result = await translateArgos(request);
  else result = await translateLibreTranslate(request);

  await addHistoryEntry({
    sourceText: request.text,
    translatedText: result.translatedText,
    sourceLang: request.sourceLang,
    targetLang: request.targetLang,
    instruction: request.instruction,
    engine: result.engine
  });
  return result;
}

function formatTextWithInstruction(text, instruction) {
  if (!instruction.trim()) return text;
  return `${instruction.trim()}\n\n${text}`;
}

async function translateLibreTranslate({ text, sourceLang, targetLang, instruction, settings }) {
  const endpoint = (settings.libretranslateUrl || "").replace(/\/$/, "");
  if (!endpoint) throw new Error("请先设置 LibreTranslate 服务地址。");

  const response = await fetch(`${endpoint}/translate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      q: formatTextWithInstruction(text, instruction),
      source: sourceLang === "auto" ? "auto" : sourceLang,
      target: targetLang,
      format: "text"
    })
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 403 && endpoint === "https://libretranslate.com") {
      try {
        return await translateGoogleWeb({ text, sourceLang, targetLang, instruction, settings });
      } catch {
        throw new Error("LibreTranslate 公共接口返回 403。请改用 Google Web Free，或填写 Azure/DeepL Key，或换成你自托管的 LibreTranslate 地址。");
      }
    }
    throw new Error(data.error || `LibreTranslate 请求失败：${response.status}`);
  }
  return { engine: "libretranslate", translatedText: data.translatedText || "" };
}

async function translateGoogleWeb({ text, sourceLang, targetLang, instruction }) {
  const url = new URL("https://translate.googleapis.com/translate_a/single");
  url.searchParams.set("client", "gtx");
  url.searchParams.set("sl", sourceLang === "auto" ? "auto" : sourceLang);
  url.searchParams.set("tl", targetLang);
  url.searchParams.set("dt", "t");
  url.searchParams.set("q", formatTextWithInstruction(text, instruction));

  try {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Google Web Free 请求失败：${response.status}`);
    }
    const data = await response.json();
    const translatedText = Array.isArray(data?.[0]) ? data[0].map((part) => part[0]).join("") : "";
    if (!translatedText) throw new Error("Google Web Free 没有返回译文。");
    return { engine: "googleweb", translatedText };
  } catch {
    return translateMyMemory({ text, sourceLang, targetLang, instruction });
  }
}

async function translateMyMemory({ text, sourceLang, targetLang, instruction }) {
  const detectedSource = sourceLang === "auto" ? detectSourceLanguage(text) : sourceLang;
  if (detectedSource === targetLang) {
    return { engine: "mymemory", translatedText: text, note: "源语言和目标语言相同，已保留原文。" };
  }
  const url = new URL("https://api.mymemory.translated.net/get");
  url.searchParams.set("q", formatTextWithInstruction(text, instruction));
  url.searchParams.set("langpair", `${detectedSource}|${targetLang}`);

  const response = await fetch(url);
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.responseStatus >= 400) {
    throw new Error(data.responseDetails || `MyMemory 请求失败：${response.status}`);
  }
  return { engine: "mymemory", translatedText: data.responseData?.translatedText || "" };
}

function detectSourceLanguage(text) {
  if (/[\u4e00-\u9fff]/.test(text)) return "zh";
  if (/[\u3040-\u30ff]/.test(text)) return "ja";
  if (/[\uac00-\ud7af]/.test(text)) return "ko";
  if (/[\u0400-\u04ff]/.test(text)) return "ru";
  if (/[\u0600-\u06ff]/.test(text)) return "ar";
  if (/[\u0e00-\u0e7f]/.test(text)) return "th";
  return "en";
}

async function translateDeepL({ text, sourceLang, targetLang, instruction, settings }) {
  const key = settings.apiKeys.deepl;
  if (!key) throw new Error("请先在设置里填写 DeepL API Key。");

  const params = new URLSearchParams();
  params.set("text", formatTextWithInstruction(text, instruction));
  params.set("target_lang", normalizeDeepLLang(targetLang));
  if (sourceLang !== "auto") params.set("source_lang", normalizeDeepLLang(sourceLang));

  const host = key.endsWith(":fx") ? "https://api-free.deepl.com" : "https://api.deepl.com";
  const response = await fetch(`${host}/v2/translate`, {
    method: "POST",
    headers: { Authorization: `DeepL-Auth-Key ${key}` },
    body: params
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || `DeepL 请求失败：${response.status}`);
  }
  return { engine: "deepl", translatedText: data.translations?.[0]?.text || "" };
}

async function translateAzure({ text, sourceLang, targetLang, instruction, settings }) {
  const key = settings.apiKeys.azure;
  const region = settings.apiKeys.azureRegion;
  if (!key || !region) throw new Error("请先在设置里填写 Azure Key 和 Region。");

  const url = new URL("https://api.cognitive.microsofttranslator.com/translate");
  url.searchParams.set("api-version", "3.0");
  url.searchParams.set("to", targetLang);
  if (sourceLang !== "auto") url.searchParams.set("from", sourceLang);

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Ocp-Apim-Subscription-Key": key,
      "Ocp-Apim-Subscription-Region": region
    },
    body: JSON.stringify([{ Text: formatTextWithInstruction(text, instruction) }])
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error?.message || `Azure Translator 请求失败：${response.status}`);
  }
  return { engine: "azure", translatedText: data[0]?.translations?.[0]?.text || "" };
}

async function translateGoogle({ text, sourceLang, targetLang, instruction, settings }) {
  const key = settings.apiKeys.google;
  if (!key) throw new Error("请先在设置里填写 Google Cloud Translation API Key。");

  const response = await fetch(`https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(key)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      q: formatTextWithInstruction(text, instruction),
      source: sourceLang === "auto" ? undefined : sourceLang,
      target: targetLang,
      format: "text"
    })
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error?.message || `Google Translation 请求失败：${response.status}`);
  }
  return { engine: "google", translatedText: data.data?.translations?.[0]?.translatedText || "" };
}

async function translateArgos({ text, sourceLang, targetLang }) {
  await ensureOfflineService();
  const response = await fetch(`http://127.0.0.1:${OFFLINE_PORT}/translate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, sourceLang, targetLang })
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `Argos Offline 请求失败：${response.status}`);
  }
  return { engine: "argos", translatedText: data.translatedText || "" };
}

function normalizeDeepLLang(lang) {
  const map = { zh: "ZH", en: "EN", ja: "JA", ko: "KO", fr: "FR", es: "ES", de: "DE", ru: "RU", it: "IT", pt: "PT" };
  return map[lang] || lang.toUpperCase();
}

async function ensureOfflineService() {
  if (await isOfflineHealthy()) return;
  if (!offlineProcess) {
    const script = path.join(__dirname, "..", "python", "offline_service.py");
    offlineProcess = spawn("python", [script, String(OFFLINE_PORT)], {
      windowsHide: true,
      stdio: "ignore"
    });
    offlineProcess.on("exit", () => { offlineProcess = undefined; });
  }

  const started = await waitForOfflineService();
  if (!started) throw new Error("离线翻译服务启动失败。请确认 Python 可用，并安装 argostranslate。");
}

function isOfflineHealthy() {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${OFFLINE_PORT}/health`, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on("error", () => resolve(false));
    req.setTimeout(600, () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForOfflineService() {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (await isOfflineHealthy()) return true;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

async function capturePrimaryScreen() {
  const sources = await desktopCapturer.getSources({
    types: ["screen"],
    thumbnailSize: { width: 2400, height: 1600 }
  });
  const primary = sources[0];
  if (!primary) throw new Error("没有找到可截图的屏幕。");
  return primary.thumbnail.toDataURL();
}

app.whenReady().then(() => {
  createWindow();
  createTray();
  globalShortcut.register("CommandOrControl+Shift+T", showMainWindow);
});

app.on("before-quit", () => {
  app.isQuitting = true;
  if (offlineProcess) offlineProcess.kill();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

ipcMain.handle("settings:read", readSettings);
ipcMain.handle("settings:write", (_event, settings) => writeSettings(settings));
ipcMain.handle("translate", (_event, payload) => translate(payload));
ipcMain.handle("clipboard:write", (_event, text) => clipboard.writeText(text || ""));
ipcMain.handle("screen:capture", capturePrimaryScreen);
ipcMain.handle("history:list", readHistory);
ipcMain.handle("history:toggleStar", (_event, id) => toggleHistoryStar(id));
ipcMain.handle("history:delete", (_event, id) => deleteHistoryEntry(id));
ipcMain.handle("history:clearUnstarred", clearUnstarredHistory);
