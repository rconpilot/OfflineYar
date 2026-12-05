import { getAllPagesMeta, getPageById, deletePage } from "./db.js";

const statCountEl = document.getElementById("statCount");
const statSizeEl = document.getElementById("statSize");
const searchInput = document.getElementById("searchInput");
const clearSearchBtn = document.getElementById("clearSearchBtn");
const sortSelect = document.getElementById("sortSelect");
const cardsGrid = document.getElementById("cardsGrid");
const emptyState = document.getElementById("emptyState");
const emptyTitle = document.getElementById("emptyTitle");
const emptyDesc = document.getElementById("emptyDesc");
const deleteModal = document.getElementById("deleteModal");
const modalMessage = document.getElementById("modalMessage");
const cancelDeleteBtn = document.getElementById("cancelDeleteBtn");
const confirmDeleteBtn = document.getElementById("confirmDeleteBtn");

let allPages = [];
let pendingDeleteId = null;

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

function formatDate(timestamp) {
  try {
    return new Intl.DateTimeFormat("fa-IR", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toLocaleDateString();
  }
}

function createSvgIcon(paths) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  for (const d of paths) {
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", d);
    svg.appendChild(path);
  }
  return svg;
}

function openViewer(id) {
  const viewerUrl = chrome.runtime.getURL(`viewer.html?id=${encodeURIComponent(id)}`);
  window.open(viewerUrl, "_blank");
}

async function exportSnapshotFile(id) {
  const page = await getPageById(id);
  if (!page || !page.html) {
    return;
  }
  const blob = new Blob([page.html], { type: "text/html;charset=utf-8" });
  const blobUrl = URL.createObjectURL(blob);
  const safeName = (page.title || "offline-page")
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
}

function openDeleteDialog(page) {
  pendingDeleteId = page.id;
  modalMessage.textContent = `آیا از حذف «${page.title}» از کتابخانه مطمئن هستید؟ این عمل قابل بازگشت نیست.`;
  deleteModal.hidden = false;
  confirmDeleteBtn.focus();
}

function closeDeleteDialog() {
  pendingDeleteId = null;
  deleteModal.hidden = true;
}

function getFilteredAndSortedPages() {
  const query = searchInput.value.trim().toLowerCase();
  const sortMode = sortSelect.value;

  const filtered = allPages.filter((page) => {
    if (!query) {
      return true;
    }
    return (
      (page.title || "").toLowerCase().includes(query) ||
      (page.siteName || "").toLowerCase().includes(query) ||
      (page.url || "").toLowerCase().includes(query)
    );
  });

  filtered.sort((a, b) => {
    if (sortMode === "oldest") return a.savedAt - b.savedAt;
    if (sortMode === "largest") return (b.size || 0) - (a.size || 0);
    if (sortMode === "title") return (a.title || "").localeCompare(b.title || "", "fa");
    return b.savedAt - a.savedAt;
  });

  return filtered;
}

function renderStats() {
  const totalBytes = allPages.reduce((sum, item) => sum + (item.size || 0), 0);
  statCountEl.textContent = toPersianDigits(allPages.length);
  statSizeEl.textContent = formatBytes(totalBytes);
}

function renderCards() {
  const items = getFilteredAndSortedPages();
  const hasQuery = searchInput.value.trim().length > 0;
  clearSearchBtn.hidden = !hasQuery;

  cardsGrid.textContent = "";

  if (items.length === 0) {
    emptyState.hidden = false;
    if (allPages.length === 0) {
      emptyTitle.textContent = "کتابخانه شما هنوز خالی است";
      emptyDesc.textContent =
        "برای ذخیره هر صفحه وب، روی آیکون «آفلاین‌یار» در نوار مرورگر کلیک کنید و دکمه ذخیره را بزنید.";
    } else {
      emptyTitle.textContent = "نتیجه‌ای برای جستجو پیدا نشد";
      emptyDesc.textContent = "عبارت دیگری را امتحان کنید یا فیلتر جستجو را پاک کنید.";
    }
    return;
  }

  emptyState.hidden = true;

  for (const page of items) {
    const card = document.createElement("article");
    card.className = "card";

    const top = document.createElement("div");
    top.className = "card-top";

    const avatar = document.createElement("div");
    avatar.className = "site-avatar";
    if (page.favicon) {
      const img = document.createElement("img");
      img.src = page.favicon;
      img.alt = "";
      img.onerror = () => {
        img.remove();
        avatar.textContent = (page.siteName || "و").slice(0, 1).toUpperCase();
      };
      avatar.appendChild(img);
    } else {
      avatar.textContent = (page.siteName || "و").slice(0, 1).toUpperCase();
    }

    const heading = document.createElement("div");
    heading.className = "card-heading";

    const site = document.createElement("span");
    site.className = "card-site";
    site.textContent = page.siteName;

    const title = document.createElement("h2");
    title.className = "card-title";
    title.textContent = page.title;
    title.title = page.title;
    title.addEventListener("click", () => openViewer(page.id));

    heading.appendChild(site);
    heading.appendChild(title);
    top.appendChild(avatar);
    top.appendChild(heading);

    const meta = document.createElement("div");
    meta.className = "card-meta";

    const dateSpan = document.createElement("span");
    dateSpan.className = "meta-item";
    dateSpan.appendChild(
      createSvgIcon([
        "M8 2v3",
        "M16 2v3",
        "M3 9h18",
        "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z",
      ])
    );
    const dateText = document.createElement("span");
    dateText.textContent = formatDate(page.savedAt);
    dateSpan.appendChild(dateText);

    const sizeSpan = document.createElement("span");
    sizeSpan.className = "meta-item";
    sizeSpan.appendChild(
      createSvgIcon([
        "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z",
        "M14 2v6h6",
      ])
    );
    const sizeText = document.createElement("span");
    sizeText.textContent = formatBytes(page.size);
    sizeSpan.appendChild(sizeText);

    meta.appendChild(dateSpan);
    meta.appendChild(sizeSpan);

    const actions = document.createElement("div");
    actions.className = "card-actions";

    const openBtn = document.createElement("button");
    openBtn.type = "button";
    openBtn.className = "btn-open";
    openBtn.appendChild(
      createSvgIcon([
        "M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z",
        "M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z",
      ])
    );
    const openLabel = document.createElement("span");
    openLabel.textContent = "مطالعه آفلاین";
    openBtn.appendChild(openLabel);
    openBtn.addEventListener("click", () => openViewer(page.id));

    const downloadBtn = document.createElement("button");
    downloadBtn.type = "button";
    downloadBtn.className = "btn-icon";
    downloadBtn.title = "دانلود فایل HTML خودکفا";
    downloadBtn.setAttribute("aria-label", "دانلود فایل HTML");
    downloadBtn.appendChild(
      createSvgIcon([
        "M12 4v11",
        "M7.5 10.5L12 15l4.5-4.5",
        "M5 19h14",
      ])
    );
    downloadBtn.addEventListener("click", () => exportSnapshotFile(page.id));

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "btn-icon delete";
    deleteBtn.title = "حذف از کتابخانه";
    deleteBtn.setAttribute("aria-label", "حذف صفحه");
    deleteBtn.appendChild(
      createSvgIcon([
        "M3 6h18",
        "M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2",
        "M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6",
      ])
    );
    deleteBtn.addEventListener("click", () => openDeleteDialog(page));

    actions.appendChild(openBtn);
    actions.appendChild(downloadBtn);
    actions.appendChild(deleteBtn);

    card.appendChild(top);
    card.appendChild(meta);
    card.appendChild(actions);
    cardsGrid.appendChild(card);
  }
}

async function loadLibrary() {
  allPages = await getAllPagesMeta();
  renderStats();
  renderCards();
}

searchInput.addEventListener("input", renderCards);
sortSelect.addEventListener("change", renderCards);

clearSearchBtn.addEventListener("click", () => {
  searchInput.value = "";
  renderCards();
  searchInput.focus();
});

cancelDeleteBtn.addEventListener("click", closeDeleteDialog);
deleteModal.addEventListener("click", (event) => {
  if (event.target === deleteModal) {
    closeDeleteDialog();
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !deleteModal.hidden) {
    closeDeleteDialog();
  }
});

confirmDeleteBtn.addEventListener("click", async () => {
  if (!pendingDeleteId) {
    return;
  }
  await deletePage(pendingDeleteId);
  closeDeleteDialog();
  await loadLibrary();
});

loadLibrary();
