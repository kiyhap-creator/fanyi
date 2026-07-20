# 桌面翻译助手

一个 Windows 优先的简易桌面翻译工具，支持在线翻译引擎、本地 OCR，以及 Argos Translate 离线翻译桥接。

## 启动

```powershell
npm.cmd install
npm.cmd start
```

如果 PowerShell 提示 `npm.ps1` 被禁用，请使用 `npm.cmd`。

如果 Electron 运行时下载失败，可以临时使用镜像后再安装：

```powershell
$env:ELECTRON_MIRROR='https://npmmirror.com/mirrors/electron/'
npm.cmd install
```

## 已实现能力

- 输入任意文本，选择源语言和目标语言后翻译。
- 支持翻译要求，例如“正式一点”“保留格式”“翻成口语化英文”。
- 支持 Google Web Free、MyMemory Free、DeepL、Azure Translator、Google Cloud Translation、LibreTranslate、自托管 LibreTranslate、Argos Offline。
- API Key 保存在本机 Electron 用户数据目录，不写入源码。
- 支持截图 OCR：截取屏幕后在窗口中框选区域，识别文字填入原文框。
- 支持托盘常驻、复制译文、全局快捷键 `Ctrl+Shift+T` 呼出窗口。
- 支持查询翻译记录，记录可搜索、标记、删除，标记内容可快速调取。

## 免费/低成本翻译选择

- MyMemory Free：不需要 API Key，适合第一版快速测试；自动识别能力有限，应用会做基础语言判断。
- Google Web Free：不需要 API Key；部分网络环境可能无法访问，失败时会自动改用 MyMemory。
- Azure Translator：有免费 F0 档，适合作为质量更稳定的在线引擎。
- DeepL API Free：有每月免费字符额度，翻译质量好。
- Google Cloud Translation：有免费额度，但需要 Google Cloud 配置。
- LibreTranslate：可自托管，免费可控；公开实例通常有限流，遇到 403 时应用会自动尝试 Google Web Free。
- Argos Translate：本地离线，不把文本发到外部平台；需要安装 Python 包和语言模型。

## 离线翻译准备

```powershell
python -m pip install argostranslate
```

语言模型可通过 Argos Translate 官方方式安装。未安装模型时，应用会显示缺失提示，不会崩溃。

## OCR 说明

OCR 使用 Tesseract.js 在本机运行。第一次识别某些语言时会下载识别数据，之后可复用缓存。
