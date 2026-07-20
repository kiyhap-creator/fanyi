import json
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

try:
    import argostranslate.translate
except Exception:
    argostranslate = None


class Handler(BaseHTTPRequestHandler):
    def _send(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/health":
            self._send(200, {"ok": True, "argosAvailable": argostranslate is not None})
            return
        self._send(404, {"error": "Not found"})

    def do_POST(self):
        if self.path != "/translate":
            self._send(404, {"error": "Not found"})
            return

        if argostranslate is None:
            self._send(503, {"error": "未安装 argostranslate。请运行：python -m pip install argostranslate"})
            return

        length = int(self.headers.get("Content-Length", "0"))
        payload = json.loads(self.rfile.read(length).decode("utf-8") or "{}")
        text = payload.get("text", "")
        source = payload.get("sourceLang") or "auto"
        target = payload.get("targetLang") or "zh"

        if not text.strip():
            self._send(400, {"error": "请输入需要翻译的文本。"})
            return

        try:
            if source == "auto":
                installed = argostranslate.translate.get_installed_languages()
                translated = None
                for lang in installed:
                    target_lang = next((item for item in installed if item.code == target), None)
                    if target_lang:
                        translation = lang.get_translation(target_lang)
                        if translation:
                            candidate = translation.translate(text)
                            if candidate and candidate != text:
                                translated = candidate
                                break
                if not translated:
                    raise RuntimeError("离线模式无法自动识别，或缺少对应语言模型。请手动选择源语言并安装 Argos 语言包。")
            else:
                translated = argostranslate.translate.translate(text, source, target)
            self._send(200, {"translatedText": translated})
        except Exception as exc:
            self._send(500, {"error": str(exc)})

    def log_message(self, _format, *_args):
        return


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 48731
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.serve_forever()


if __name__ == "__main__":
    main()
