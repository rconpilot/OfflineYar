import { getAllPagesMeta } from "./db.js";

const tabTitleEl = document.getElementById("tabTitle");
const tabDomainEl = document.getElementById("tabDomain");
const tabFaviconWrap = document.getElementById("tabFaviconWrap");
const saveBtn = document.getElementById("saveBtn");
const saveBtnLabel = document.getElementById("saveBtnLabel");
const statusBanner = document.getElementById("statusBanner");
const openLibraryBtn = document.getElementById("openLibraryBtn");
const savedCountBadge = document.getElementById("savedCountBadge");
const totalStorageText = document.getElementById("totalStorageText");
const recentList = document.getElementById("recentList");

let activeTab = null;

function toPersianDigits(value) {
  return String(value).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]);
}

function formatBytes(bytes) {
  if (!bytes || bytes < 1024) {
    return `${toPersianDigits(bytes || 0)} بایت`;
  }
  if (bytes < 1024 * 1024) {
    return `${toPersianDigits((bytes / 1024).toFixed(1))} کیلوبایت`;
  }
  return `${toPersianDigits((bytes / (1024 * 1024)).toFixed(2))} مگابایت`;
}

function showStatus(type, message) {
  statusBanner.className = `status-banner ${type}`;
  statusBanner.textContent = message;
  statusBanner.hidden = false;
}

function openOfflineViewer(id) {
  const url = chrome.runtime.getURL(`viewer.html?id=${encodeURIComponent(id)}`);
  chrome.tabs.create({ url });
}

async function renderRecentAndStats() {
  const pages = await getAllPagesMeta();
  const totalBytes = pages.reduce((acc, item) => acc + (item.size || 0), 0);
  savedCountBadge.textContent = toPersianDigits(pages.length);
  totalStorageText.textContent = formatBytes(totalBytes);

  recentList.textContent = "";
  const recent = pages.slice(0, 3);

  if (recent.length === 0) {
    const empty = document.createElement("li");
    empty.className = "recent-empty";
    empty.textContent = "هنوز صفحه‌ای ذخیره نشده است.";
    recentList.appendChild(empty);
    return;
  }

  for (const item of recent) {
    const li = document.createElement("li");
    li.className = "recent-item";
    li.addEventListener("click", () => openOfflineViewer(item.id));

    const info = document.createElement("div");
    info.className = "recent-info";

    const title = document.createElement("div");
    title.className = "recent-title";
    title.textContent = item.title;

    const meta = document.createElement("div");
    meta.className = "recent-meta";
    meta.textContent = `${item.siteName} • ${formatBytes(item.size)}`;

    info.appendChild(title);
    info.appendChild(meta);
    li.appendChild(info);
    recentList.appendChild(li);
  }
}

async function initCurrentTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  activeTab = tab || null;

  if (!activeTab || !activeTab.url) {
    tabTitleEl.textContent = "صفحه فعالی در دسترس نیست";
    saveBtn.disabled = true;
    return;
  }

  tabTitleEl.textContent = activeTab.title || "بدون عنوان";

  try {
    const parsed = new URL(activeTab.url);
    tabDomainEl.textContent = parsed.hostname || parsed.protocol;
    const isSupported = parsed.protocol === "http:" || parsed.protocol === "https:";
    if (!isSupported) {
      saveBtn.disabled = true;
      showStatus("error", "صفحات داخلی مرورگر قابل ذخیره نیستند.");
    }
  } catch {
    tabDomainEl.textContent = "آدرس نامعتبر";
    saveBtn.disabled = true;
  }

  if (activeTab.favIconUrl && activeTab.favIconUrl.startsWith("http")) {
    const img = document.createElement("img");
    img.src = activeTab.favIconUrl;
    img.alt = "";
    img.onerror = () => img.remove();
    tabFaviconWrap.textContent = "";
    tabFaviconWrap.appendChild(img);
  }
}

saveBtn.addEventListener("click", () => {
  if (!activeTab) {
    return;
  }
  statusBanner.hidden = true;
  saveBtn.disabled = true;
  saveBtn.classList.add("is-loading");
  saveBtnLabel.textContent = "در حال جمع‌آوری تصاویر و استایل‌ها...";

  chrome.runtime.sendMessage({ type: "CAPTURE_TAB", tabId: activeTab.id }, async (response) => {
    saveBtn.classList.remove("is-loading");
    saveBtn.disabled = false;
    saveBtnLabel.textContent = "ذخیره کامل برای مطالعه آفلاین";

    if (chrome.runtime.lastError) {
      showStatus("error", "ارتباط با سرویس پس‌زمینه برقرار نشد.");
      return;
    }

    if (!response || !response.ok) {
      showStatus("error", (response && response.error) || "ذخیره صفحه با خطا مواجه شد.");
      return;
    }

    showStatus(
      "success",
      `صفحه با موفقیت ذخیره شد (${formatBytes(response.meta.size)}).`
    );
    await renderRecentAndStats();
  });
});

openLibraryBtn.addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("library.html") });
});

initCurrentTab();
renderRecentAndStats();
