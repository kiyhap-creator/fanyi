const languages = [
  ["auto", "自动识别"],
  ["zh", "中文"],
  ["en", "英语"],
  ["ja", "日语"],
  ["ko", "韩语"],
  ["fr", "法语"],
  ["es", "西班牙语"],
  ["de", "德语"],
  ["ru", "俄语"],
  ["it", "意大利语"],
  ["pt", "葡萄牙语"],
  ["ar", "阿拉伯语"],
  ["hi", "印地语"],
  ["th", "泰语"],
  ["vi", "越南语"]
];

const ocrLanguageMap = {
  auto: "eng+chi_sim+jpn+kor",
  zh: "chi_sim",
  en: "eng",
  ja: "jpn",
  ko: "kor",
  fr: "fra",
  es: "spa",
  de: "deu",
  ru: "rus",
  it: "ita",
  pt: "por",
  ar: "ara",
  hi: "hin",
  th: "tha",
  vi: "vie"
};

const state = {
  settings: null,
  history: [],
  historyFilter: "all",
  crop: {
    active: false,
    startX: 0,
    startY: 0,
    imageScaleX: 1,
    imageScaleY: 1
  }
};

const els = {};

document.addEventListener("DOMContentLoaded", init);

async function init() {
  bindElements();
  fillLanguageSelects();
  await loadSettings();
  await loadHistory();
  bindEvents();
}

function bindElements() {
  [
    "engine",
    "sourceLang",
    "targetLang",
    "preferOffline",
    "libretranslateUrl",
    "deeplKey",
    "azureKey",
    "azureRegion",
    "googleKey",
    "saveSettings",
    "statusText",
    "sourceText",
    "resultText",
    "instruction",
    "translateButton",
    "copyResult",
    "clearSource",
    "captureOcr",
    "cropOverlay",
    "screenImage",
    "cropBox",
    "cancelCrop",
    "historySearch",
    "historyAll",
    "historyStarred",
    "historyList",
    "clearHistory"
  ].forEach((id) => {
    els[id] = document.getElementById(id);
  });
}

function fillLanguageSelects() {
  els.sourceLang.innerHTML = languages.map(([code, label]) => `<option value="${code}">${label}</option>`).join("");
  els.targetLang.innerHTML = languages
    .filter(([code]) => code !== "auto")
    .map(([code, label]) => `<option value="${code}">${label}</option>`)
    .join("");
}

async function loadSettings() {
  state.settings = await window.translator.readSettings();
  els.engine.value = state.settings.defaultEngine;
  els.sourceLang.value = state.settings.sourceLang;
  els.targetLang.value = state.settings.targetLang;
  els.preferOffline.checked = Boolean(state.settings.preferOffline);
  els.libretranslateUrl.value = state.settings.libretranslateUrl || "";
  els.deeplKey.value = state.settings.apiKeys.deepl || "";
  els.azureKey.value = state.settings.apiKeys.azure || "";
  els.azureRegion.value = state.settings.apiKeys.azureRegion || "";
  els.googleKey.value = state.settings.apiKeys.google || "";
}

function bindEvents() {
  els.translateButton.addEventListener("click", runTranslate);
  els.sourceText.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") runTranslate();
  });
  els.copyResult.addEventListener("click", copyResult);
  els.clearSource.addEventListener("click", () => {
    els.sourceText.value = "";
    els.resultText.value = "";
    setStatus("已清空。");
  });
  els.saveSettings.addEventListener("click", saveSettings);
  els.captureOcr.addEventListener("click", beginOcrCapture);
  els.cancelCrop.addEventListener("click", hideCropOverlay);
  els.historySearch.addEventListener("input", renderHistory);
  els.historyAll.addEventListener("click", () => setHistoryFilter("all"));
  els.historyStarred.addEventListener("click", () => setHistoryFilter("starred"));
  els.clearHistory.addEventListener("click", clearUnstarredHistory);
  els.historyList.addEventListener("click", handleHistoryClick);
  els.screenImage.addEventListener("mousedown", startCrop);
  window.addEventListener("mousemove", moveCrop);
  window.addEventListener("mouseup", finishCrop);
}

async function runTranslate() {
  setBusy(true, "正在翻译...");
  try {
    const payload = {
      text: els.sourceText.value,
      sourceLang: els.sourceLang.value,
      targetLang: els.targetLang.value,
      instruction: els.instruction.value,
      engine: els.preferOffline.checked ? "argos" : els.engine.value
    };
    const result = await window.translator.translate(payload);
    els.resultText.value = result.translatedText;
    await loadHistory();
    setStatus(result.note || `完成。使用引擎：${engineLabel(result.engine)}`);
  } catch (error) {
    setStatus(cleanError(error, "翻译失败。"), true);
  } finally {
    setBusy(false);
  }
}

async function loadHistory() {
  state.history = await window.translator.listHistory();
  renderHistory();
}

function renderHistory() {
  const query = els.historySearch.value.trim().toLowerCase();
  const entries = state.history.filter((item) => {
    const matchesFilter = state.historyFilter === "all" || item.starred;
    const haystack = `${item.sourceText} ${item.translatedText} ${item.instruction || ""}`.toLowerCase();
    return matchesFilter && (!query || haystack.includes(query));
  });

  if (!entries.length) {
    els.historyList.innerHTML = `<div class="empty-history">${state.historyFilter === "starred" ? "还没有标记记录。" : "翻译后会自动出现在这里。"}</div>`;
    return;
  }

  els.historyList.innerHTML = entries.map((item) => `
    <article class="history-item" data-id="${escapeHtml(item.id)}">
      <button class="history-main" type="button" data-action="use" title="调取这条记录">
        <span class="history-source">${escapeHtml(compactText(item.sourceText))}</span>
        <span class="history-target">${escapeHtml(compactText(item.translatedText))}</span>
        <span class="history-meta">${escapeHtml(languageName(item.sourceLang))} → ${escapeHtml(languageName(item.targetLang))} · ${escapeHtml(engineLabel(item.engine))}</span>
      </button>
      <div class="history-actions">
        <button class="icon-action ${item.starred ? "is-starred" : ""}" type="button" data-action="star" title="${item.starred ? "取消标记" : "标记"}">${item.starred ? "★" : "☆"}</button>
        <button class="icon-action" type="button" data-action="delete" title="删除">×</button>
      </div>
    </article>
  `).join("");
}

function setHistoryFilter(filter) {
  state.historyFilter = filter;
  els.historyAll.classList.toggle("active", filter === "all");
  els.historyStarred.classList.toggle("active", filter === "starred");
  renderHistory();
}

async function handleHistoryClick(event) {
  const button = event.target.closest("button[data-action]");
  const itemEl = event.target.closest(".history-item");
  if (!button || !itemEl) return;
  const item = state.history.find((entry) => entry.id === itemEl.dataset.id);
  if (!item) return;

  if (button.dataset.action === "use") {
    els.sourceText.value = item.sourceText;
    els.resultText.value = item.translatedText;
    els.sourceLang.value = item.sourceLang;
    els.targetLang.value = item.targetLang;
    els.instruction.value = item.instruction || "";
    if (item.engine !== "argos") els.engine.value = item.engine;
    setStatus("已调取历史记录。");
    return;
  }

  if (button.dataset.action === "star") {
    await window.translator.toggleHistoryStar(item.id);
    await loadHistory();
    setStatus(item.starred ? "已取消标记。" : "已标记，可在已标记里快速调取。");
    return;
  }

  if (button.dataset.action === "delete") {
    state.history = await window.translator.deleteHistory(item.id);
    renderHistory();
    setStatus("记录已删除。");
  }
}

async function clearUnstarredHistory() {
  state.history = await window.translator.clearUnstarredHistory();
  renderHistory();
  setStatus("未标记记录已清理。");
}

async function saveSettings() {
  setBusy(true, "正在保存设置...");
  try {
    state.settings = await window.translator.writeSettings(readSettingsFromForm());
    setStatus("设置已保存。");
  } catch (error) {
    setStatus(cleanError(error, "保存失败。"), true);
  } finally {
    setBusy(false);
  }
}

function readSettingsFromForm() {
  return {
    defaultEngine: els.engine.value,
    sourceLang: els.sourceLang.value,
    targetLang: els.targetLang.value,
    preferOffline: els.preferOffline.checked,
    libretranslateUrl: els.libretranslateUrl.value.trim(),
    apiKeys: {
      deepl: els.deeplKey.value.trim(),
      azure: els.azureKey.value.trim(),
      azureRegion: els.azureRegion.value.trim(),
      google: els.googleKey.value.trim()
    }
  };
}

async function copyResult() {
  await window.translator.copy(els.resultText.value);
  setStatus("译文已复制。");
}

async function beginOcrCapture() {
  setBusy(true, "正在截取屏幕...");
  try {
    const dataUrl = await window.translator.captureScreen();
    els.screenImage.src = dataUrl;
    els.screenImage.onload = () => {
      els.cropOverlay.classList.remove("hidden");
      els.cropBox.classList.add("hidden");
      setBusy(false, "拖拽选择要识别的文字区域。");
    };
  } catch (error) {
    setBusy(false);
    setStatus(cleanError(error, "截图失败。"), true);
  }
}

function startCrop(event) {
  const rect = els.screenImage.getBoundingClientRect();
  state.crop.active = true;
  state.crop.startX = event.clientX - rect.left + els.screenImage.parentElement.scrollLeft;
  state.crop.startY = event.clientY - rect.top + els.screenImage.parentElement.scrollTop;
  updateCropBox(state.crop.startX, state.crop.startY, 0, 0);
}

function moveCrop(event) {
  if (!state.crop.active) return;
  const rect = els.screenImage.getBoundingClientRect();
  const currentX = event.clientX - rect.left + els.screenImage.parentElement.scrollLeft;
  const currentY = event.clientY - rect.top + els.screenImage.parentElement.scrollTop;
  const left = Math.min(state.crop.startX, currentX);
  const top = Math.min(state.crop.startY, currentY);
  const width = Math.abs(currentX - state.crop.startX);
  const height = Math.abs(currentY - state.crop.startY);
  updateCropBox(left, top, width, height);
}

async function finishCrop() {
  if (!state.crop.active) return;
  state.crop.active = false;

  const box = cropBoxRect();
  if (box.width < 12 || box.height < 12) {
    els.cropBox.classList.add("hidden");
    return;
  }

  hideCropOverlay();
  await recognizeCrop(box);
}

function updateCropBox(left, top, width, height) {
  els.cropBox.classList.remove("hidden");
  Object.assign(els.cropBox.style, {
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
    height: `${height}px`
  });
}

function cropBoxRect() {
  return {
    left: parseFloat(els.cropBox.style.left || "0"),
    top: parseFloat(els.cropBox.style.top || "0"),
    width: parseFloat(els.cropBox.style.width || "0"),
    height: parseFloat(els.cropBox.style.height || "0")
  };
}

function hideCropOverlay() {
  state.crop.active = false;
  els.cropOverlay.classList.add("hidden");
}

async function recognizeCrop(box) {
  setBusy(true, "正在识别文字...");
  try {
    const image = els.screenImage;
    const canvas = document.createElement("canvas");
    const scaleX = image.naturalWidth / image.width;
    const scaleY = image.naturalHeight / image.height;
    canvas.width = Math.round(box.width * scaleX);
    canvas.height = Math.round(box.height * scaleY);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(
      image,
      Math.round(box.left * scaleX),
      Math.round(box.top * scaleY),
      canvas.width,
      canvas.height,
      0,
      0,
      canvas.width,
      canvas.height
    );

    const lang = ocrLanguageMap[els.sourceLang.value] || ocrLanguageMap.auto;
    const result = await Tesseract.recognize(canvas, lang, {
      logger: (message) => {
        if (message.status === "recognizing text") {
          setStatus(`正在识别文字... ${Math.round(message.progress * 100)}%`);
        }
      }
    });
    const text = result.data.text.trim();
    els.sourceText.value = text;
    setStatus(text ? "OCR 完成，已填入原文。" : "OCR 未识别到文字。");
  } catch (error) {
    setStatus(cleanError(error, "OCR 识别失败。"), true);
  } finally {
    setBusy(false);
  }
}

function setBusy(isBusy, message) {
  els.translateButton.disabled = isBusy;
  els.captureOcr.disabled = isBusy;
  els.saveSettings.disabled = isBusy;
  if (message) setStatus(message);
}

function setStatus(message, isError = false) {
  els.statusText.textContent = message;
  els.statusText.style.color = isError ? "var(--danger)" : "var(--muted)";
}

function engineLabel(engine) {
  return {
    googleweb: "Google Web Free",
    mymemory: "MyMemory Free",
    libretranslate: "LibreTranslate",
    azure: "Azure Translator",
    deepl: "DeepL",
    google: "Google Cloud",
    argos: "Argos Offline"
  }[engine] || engine;
}

function languageName(code) {
  return languages.find(([value]) => value === code)?.[1] || code;
}

function compactText(text) {
  const cleaned = String(text || "").replace(/\s+/g, " ").trim();
  return cleaned.length > 72 ? `${cleaned.slice(0, 72)}...` : cleaned;
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function cleanError(error, fallback) {
  return String(error?.message || error || fallback)
    .replace(/^Error invoking remote method '[^']+':\s*/, "")
    .replace(/^Error:\s*/, "")
    .trim() || fallback;
}
