import { getPageById } from "./db.js";

const readerBar = document.getElementById("readerBar");
const viewerTitle = document.getElementById("viewerTitle");
const viewerMeta = document.getElementById("viewerMeta");
const originalLink = document.getElementById("originalLink");
const downloadHtmlBtn = document.getElementById("downloadHtmlBtn");
const toggleBarBtn = document.getElementById("toggleBarBtn");
const restoreBarBtn = document.getElementById("restoreBarBtn");
const snapshotFrame = document.getElementById("snapshotFrame");
const errorView = document.getElementById("errorView");

let currentPage = null;

function formatDate(timestamp) {
  try {
    return new Intl.DateTimeFormat("fa-IR", {
      year: "numeric",
      month: "long",
      day: "numeric",
    }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toLocaleDateString();
  }
}

async function initViewer() {
  const params = new URLSearchParams(location.search);
  const id = params.get("id");

  if (!id) {
    errorView.hidden = false;
    return;
  }

  const page = await getPageById(id);
  if (!page || !page.html) {
    errorView.hidden = false;
    return;
  }

  currentPage = page;
  document.title = `${page.title} — آفلاین‌یار`;
  viewerTitle.textContent = page.title;
  viewerMeta.textContent = `${page.siteName} • ذخیره‌شده در ${formatDate(page.savedAt)}`;
  originalLink.href = page.url;
  snapshotFrame.srcdoc = page.html;
}

downloadHtmlBtn.addEventListener("click", () => {
  if (!currentPage || !currentPage.html) {
    return;
  }
  const blob = new Blob([currentPage.html], { type: "text/html;charset=utf-8" });
  const blobUrl = URL.createObjectURL(blob);
  const safeName = (currentPage.title || "offline-page")
    .replace(/[\\/:*?"<>|]+/g, "")
    .trim()
    .slice(0, 60) || "offline-page";
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = `${safeName}.html`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 4000);
});

toggleBarBtn.addEventListener("click", () => {
  readerBar.classList.add("is-hidden");
  restoreBarBtn.hidden = false;
});

restoreBarBtn.addEventListener("click", () => {
  readerBar.classList.remove("is-hidden");
  restoreBarBtn.hidden = true;
});

initViewer();
