const samples = [
  { text: "\u4f60\u597d", from: "zh", to: "en" },
  { text: "\u4e2d\u56fd\u6c7d\u8f66\u9500\u552e", from: "zh", to: "en" },
  { text: "hello", from: "en", to: "zh" },
  { text: "\u4f60\u597d", from: "zh", to: "zh", expectedSame: true }
];

async function translateWithMyMemory({ text, from, to }) {
  if (from === to) return text;
  const url = new URL("https://api.mymemory.translated.net/get");
  url.searchParams.set("q", text);
  url.searchParams.set("langpair", `${from}|${to}`);

  const response = await fetch(url);
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.responseStatus >= 400) {
    throw new Error(data.responseDetails || `MyMemory failed with status ${response.status}`);
  }
  return data.responseData?.translatedText || "";
}

(async () => {
  for (const sample of samples) {
    const translated = await translateWithMyMemory(sample);
    console.log(`${sample.from}->${sample.to}: ${sample.text} => ${translated}`);
    if (!translated.trim()) {
      throw new Error(`Empty translation for ${sample.text}`);
    }
  }
})().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
