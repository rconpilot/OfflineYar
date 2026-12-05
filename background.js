import { savePage } from "./db.js";

const MAX_ASSET_BYTES = 5 * 1024 * 1024;

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, chunk);
  }
  return btoa(binary);
}

async function fetchAssetAsDataUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const response = await fetch(url, {
      signal: controller.signal,
      credentials: "include",
      cache: "force-cache",
    });
    clearTimeout(timer);
    if (!response.ok) {
      return null;
    }
    const contentLength = Number(response.headers.get("content-length") || 0);
    if (contentLength > MAX_ASSET_BYTES) {
      return null;
    }
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > MAX_ASSET_BYTES) {
      return null;
    }
    const rawType = response.headers.get("content-type") || "application/octet-stream";
    const mimeType = rawType.split(";")[0].trim() || "application/octet-stream";
    const base64 = arrayBufferToBase64(buffer);
    return `data:${mimeType};base64,${base64}`;
  } catch {
    return null;
  }
}

async function fetchAssetAsText(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const response = await fetch(url, {
      signal: controller.signal,
      credentials: "include",
      cache: "force-cache",
    });
    clearTimeout(timer);
    if (!response.ok) {
      return null;
    }
    return await response.text();
  } catch {
    return null;
  }
}

async function captureAndSaveTab(tabId) {
  const tab = await chrome.tabs.get(tabId);
  if (!tab || !tab.url) {
    throw new Error("تب فعالی یافت نشد.");
  }
  const parsedUrl = new URL(tab.url);
  if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
    throw new Error("امکان ذخیره صفحات داخلی مرورگر وجود ندارد.");
  }

  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["capture.js"],
  });

  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => window.__offlineYarCapture(),
  });

  if (!results || !results[0] || !results[0].result) {
    throw new Error("استخراج محتوای صفحه ناموفق بود.");
  }

  const snapshot = results[0].result;
  const htmlBytes = new TextEncoder().encode(snapshot.html).byteLength;
  const id = `oy_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

  const record = {
    id,
    title: snapshot.title || tab.title || parsedUrl.hostname,
    url: snapshot.url || tab.url,
    siteName: snapshot.siteName || parsedUrl.hostname.replace(/^www\./, ""),
    favicon: snapshot.favicon || "",
    html: snapshot.html,
    size: htmlBytes,
    savedAt: Date.now(),
  };

  await savePage(record);

  return {
    id: record.id,
    title: record.title,
    url: record.url,
    siteName: record.siteName,
    favicon: record.favicon,
    size: record.size,
    savedAt: record.savedAt,
  };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) {
    return false;
  }

  if (message.type === "FETCH_ASSET_DATA_URL") {
    fetchAssetAsDataUrl(message.url).then((dataUrl) => {
      sendResponse({ dataUrl });
    });
    return true;
  }

  if (message.type === "FETCH_ASSET_TEXT") {
    fetchAssetAsText(message.url).then((text) => {
      sendResponse({ text });
    });
    return true;
  }

  if (message.type === "CAPTURE_TAB") {
    captureAndSaveTab(message.tabId)
      .then((meta) => sendResponse({ ok: true, meta }))
      .catch((error) => sendResponse({ ok: false, error: error.message || "خطا در ذخیره صفحه" }));
    return true;
  }

  return false;
});
