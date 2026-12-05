(() => {
  if (window.__offlineYarCapture) {
    return;
  }

  let assetCache = new Map();

  function resolveUrl(rawUrl, baseUrl) {
    try {
      return new URL(rawUrl, baseUrl).href;
    } catch {
      return null;
    }
  }

  function isHttpUrl(url) {
    try {
      const parsed = new URL(url);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      return false;
    }
  }

  function fetchDataUrl(url) {
    if (!url || url.startsWith("data:")) {
      return Promise.resolve(url || null);
    }
    if (!isHttpUrl(url)) {
      return Promise.resolve(null);
    }
    if (assetCache.has(url)) {
      return assetCache.get(url);
    }
    const promise = new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: "FETCH_ASSET_DATA_URL", url }, (res) => {
        if (chrome.runtime.lastError || !res || !res.dataUrl) {
          resolve(null);
        } else {
          resolve(res.dataUrl);
        }
      });
    });
    assetCache.set(url, promise);
    return promise;
  }

  function fetchText(url) {
    if (!isHttpUrl(url)) {
      return Promise.resolve(null);
    }
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: "FETCH_ASSET_TEXT", url }, (res) => {
        if (chrome.runtime.lastError || !res || typeof res.text !== "string") {
          resolve(null);
        } else {
          resolve(res.text);
        }
      });
    });
  }

  async function runWithConcurrency(items, limit, worker) {
    let index = 0;
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (index < items.length) {
        const current = index;
        index += 1;
        await worker(items[current], current);
      }
    });
    await Promise.all(workers);
  }

  async function inlineCssUrls(cssText, baseUrl, depth = 0) {
    if (!cssText || depth > 2) {
      return cssText || "";
    }

    let processed = cssText;

    const importRegex = /@import\s+(?:url\()?['"]?([^'"\)\s]+)['"]?\)?[^;]*;/gi;
    const imports = [...processed.matchAll(importRegex)];
    for (const match of imports) {
      const fullMatch = match[0];
      const importHref = match[1];
      const resolved = resolveUrl(importHref, baseUrl);
      if (resolved) {
        const importedCss = await fetchText(resolved);
        if (importedCss) {
          const nested = await inlineCssUrls(importedCss, resolved, depth + 1);
          processed = processed.replace(fullMatch, nested);
        }
      }
    }

    const urlRegex = /url\(\s*(['"]?)([^)'"]+)\1\s*\)/gi;
    const matches = [...processed.matchAll(urlRegex)];
    const uniqueTargets = new Map();

    for (const match of matches) {
      const raw = match[2].trim();
      if (!raw || raw.startsWith("data:") || raw.startsWith("#")) {
        continue;
      }
      const abs = resolveUrl(raw, baseUrl);
      if (abs && isHttpUrl(abs)) {
        uniqueTargets.set(match[0], abs);
      }
    }

    const entries = [...uniqueTargets.entries()];
    const replacements = new Map();

    await runWithConcurrency(entries, 6, async ([token, absUrl]) => {
      const dataUrl = await fetchDataUrl(absUrl);
      if (dataUrl) {
        replacements.set(token, `url("${dataUrl}")`);
      }
    });

    for (const [token, replacement] of replacements.entries()) {
      processed = processed.split(token).join(replacement);
    }

    return processed;
  }

  function readLocalStylesheetText(href) {
    for (const sheet of Array.from(document.styleSheets)) {
      if (sheet.href === href) {
        try {
          const rules = sheet.cssRules;
          if (rules) {
            return Array.from(rules)
              .map((r) => r.cssText)
              .join("\n");
          }
        } catch {
          return null;
        }
      }
    }
    return null;
  }

  function extractSiteName() {
    const ogSite = document.querySelector('meta[property="og:site_name"]');
    if (ogSite && ogSite.content && ogSite.content.trim()) {
      return ogSite.content.trim();
    }
    return location.hostname.replace(/^www\./, "");
  }

  async function extractFavicon() {
    const iconLink = document.querySelector(
      'link[rel="icon"], link[rel="shortcut icon"], link[rel="apple-touch-icon"]'
    );
    const href = iconLink
      ? resolveUrl(iconLink.getAttribute("href"), location.href)
      : resolveUrl("/favicon.ico", location.href);
    if (!href) {
      return "";
    }
    const dataUrl = await fetchDataUrl(href);
    return dataUrl || "";
  }

  window.__offlineYarCapture = async function captureSnapshot() {
    assetCache = new Map();
    const pageUrl = location.href;
    const liveCanvases = Array.from(document.querySelectorAll("canvas"));
    const liveImages = Array.from(document.querySelectorAll("img"));
    const clone = document.documentElement.cloneNode(true);

    const removableSelectors = [
      "script",
      "noscript",
      'link[rel="preload"]',
      'link[rel="prefetch"]',
      'link[rel="modulepreload"]',
      'link[rel="dns-prefetch"]',
      'link[rel="preconnect"]',
      'meta[http-equiv="Content-Security-Policy"]',
    ];
    clone.querySelectorAll(removableSelectors.join(",")).forEach((el) => el.remove());

    clone.querySelectorAll("picture source").forEach((srcEl) => srcEl.remove());

    const clonedImages = Array.from(clone.querySelectorAll("img"));
    await runWithConcurrency(clonedImages, 8, async (imgEl, idx) => {
      const liveImg = liveImages[idx];
      let rawSrc = null;
      if (liveImg) {
        const lazySrc =
          liveImg.getAttribute("data-src") ||
          liveImg.getAttribute("data-lazy-src") ||
          liveImg.getAttribute("data-original") ||
          liveImg.getAttribute("data-lazy");
        const current = liveImg.currentSrc || liveImg.src || "";
        if (
          lazySrc &&
          (!current || current.startsWith("data:") || !liveImg.complete || liveImg.naturalWidth === 0)
        ) {
          rawSrc = lazySrc;
        } else {
          rawSrc = current || lazySrc;
        }
      }
      if (!rawSrc) {
        rawSrc =
          imgEl.getAttribute("src") ||
          imgEl.getAttribute("data-src") ||
          imgEl.getAttribute("data-lazy-src") ||
          imgEl.getAttribute("data-original");
      }
      const absSrc = resolveUrl(rawSrc, pageUrl);
      imgEl.removeAttribute("srcset");
      imgEl.removeAttribute("sizes");
      imgEl.removeAttribute("loading");
      imgEl.removeAttribute("decoding");
      if (!absSrc) {
        return;
      }
      if (absSrc.startsWith("data:")) {
        imgEl.setAttribute("src", absSrc);
        return;
      }
      const dataUrl = await fetchDataUrl(absSrc);
      if (dataUrl) {
        imgEl.setAttribute("src", dataUrl);
      }
    });

    const clonedCanvases = Array.from(clone.querySelectorAll("canvas"));
    clonedCanvases.forEach((clonedCanvas, idx) => {
      const live = liveCanvases[idx];
      if (!live) {
        return;
      }
      try {
        const dataUrl = live.toDataURL("image/png");
        const img = document.createElement("img");
        img.src = dataUrl;
        img.className = clonedCanvas.className;
        img.setAttribute("style", clonedCanvas.getAttribute("style") || "");
        if (live.width) img.width = live.width;
        if (live.height) img.height = live.height;
        clonedCanvas.replaceWith(img);
      } catch {
        return;
      }
    });

    const stylesheetLinks = Array.from(clone.querySelectorAll('link[rel="stylesheet"]'));
    await runWithConcurrency(stylesheetLinks, 5, async (linkEl) => {
      const hrefAttr = linkEl.getAttribute("href");
      const absHref = resolveUrl(hrefAttr, pageUrl);
      if (!absHref) {
        linkEl.remove();
        return;
      }
      let cssText = readLocalStylesheetText(absHref);
      if (!cssText) {
        cssText = await fetchText(absHref);
      }
      if (cssText) {
        const inlinedCss = await inlineCssUrls(cssText, absHref);
        const styleEl = document.createElement("style");
        const media = linkEl.getAttribute("media");
        if (media) {
          styleEl.setAttribute("media", media);
        }
        styleEl.textContent = inlinedCss;
        linkEl.replaceWith(styleEl);
      } else {
        linkEl.remove();
      }
    });

    const inlineStyles = Array.from(clone.querySelectorAll("style"));
    await runWithConcurrency(inlineStyles, 4, async (styleEl) => {
      if (styleEl.textContent && styleEl.textContent.includes("url(")) {
        styleEl.textContent = await inlineCssUrls(styleEl.textContent, pageUrl);
      }
    });

    const clonedVideos = Array.from(clone.querySelectorAll("video"));
    await runWithConcurrency(clonedVideos, 4, async (videoEl) => {
      const poster = videoEl.getAttribute("poster");
      if (poster) {
        const absPoster = resolveUrl(poster, pageUrl);
        if (absPoster && !absPoster.startsWith("data:")) {
          const posterData = await fetchDataUrl(absPoster);
          if (posterData) {
            videoEl.setAttribute("poster", posterData);
          }
        }
      }
      const videoSrc = videoEl.getAttribute("src");
      if (videoSrc) {
        const absVideoSrc = resolveUrl(videoSrc, pageUrl);
        if (absVideoSrc) {
          videoEl.setAttribute("src", absVideoSrc);
        }
      }
      videoEl.querySelectorAll("source").forEach((sourceEl) => {
        const sourceSrc = sourceEl.getAttribute("src");
        if (sourceSrc) {
          const absSourceSrc = resolveUrl(sourceSrc, pageUrl);
          if (absSourceSrc) {
            sourceEl.setAttribute("src", absSourceSrc);
          }
        }
      });
    });

    const svgImages = Array.from(clone.querySelectorAll("image"));
    await runWithConcurrency(svgImages, 6, async (svgImg) => {
      const rawHref = svgImg.getAttribute("href") || svgImg.getAttribute("xlink:href");
      const absHref = resolveUrl(rawHref, pageUrl);
      if (!absHref || absHref.startsWith("data:")) {
        return;
      }
      const dataUrl = await fetchDataUrl(absHref);
      if (dataUrl) {
        svgImg.setAttribute("href", dataUrl);
        svgImg.removeAttribute("xlink:href");
      }
    });

    const styledElements = Array.from(clone.querySelectorAll("[style]")).filter((el) =>
      (el.getAttribute("style") || "").includes("url(")
    );
    await runWithConcurrency(styledElements, 6, async (el) => {
      const styleValue = el.getAttribute("style");
      const inlined = await inlineCssUrls(styleValue, pageUrl);
      el.setAttribute("style", inlined);
    });

    clone.querySelectorAll("a[href]").forEach((anchor) => {
      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:")) {
        return;
      }
      const abs = resolveUrl(href, pageUrl);
      if (abs) {
        anchor.setAttribute("href", abs);
        anchor.setAttribute("target", "_blank");
        anchor.setAttribute("rel", "noopener noreferrer");
      }
    });

    const head = clone.querySelector("head");
    if (head) {
      if (!head.querySelector("meta[charset]")) {
        const metaCharset = document.createElement("meta");
        metaCharset.setAttribute("charset", "utf-8");
        head.prepend(metaCharset);
      }
    }

    const favicon = await extractFavicon();
    const html = `<!DOCTYPE html>\n${clone.outerHTML}`;

    return {
      title: (document.title || "").trim() || location.hostname,
      url: pageUrl,
      siteName: extractSiteName(),
      favicon,
      html,
    };
  };
})();
