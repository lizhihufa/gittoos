(() => {
  const OWNER = "lizhihufa";
  const REPO = "gittoos";
  const FALLBACK_TAG = "v0.1.5";
  const releasesLatest = `https://github.com/${OWNER}/${REPO}/releases/latest`;
  const apiLatest = `https://api.github.com/repos/${OWNER}/${REPO}/releases/latest`;

  const btn = document.getElementById("btn-download");
  const btnHero = document.getElementById("btn-download-hero");
  const btnNav = document.getElementById("btn-download-nav");
  const verEl = document.getElementById("dl-version");
  const heroMeta = document.getElementById("hero-meta");
  const hint = document.getElementById("dl-hint");
  const assetEl = document.getElementById("dl-asset");
  const yearEl = document.getElementById("year");

  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  function pickAsset(assets) {
    if (!Array.isArray(assets) || assets.length === 0) return null;
    const names = assets.map((a) => ({
      a,
      n: String(a.name || "").toLowerCase(),
    }));
    const light = names.find(
      (x) => x.n.endsWith(".exe") && x.n.includes("setup-light"),
    );
    if (light) return light.a;
    const setup = names.find(
      (x) =>
        x.n.endsWith(".exe") &&
        (x.n.includes("setup") ||
          x.n.includes("青枝") ||
          x.n.includes("qingzhi")),
    );
    if (setup) return setup.a;
    return names.find((x) => x.n.endsWith(".exe"))?.a || null;
  }

  function applyDownload(url, tag, assetName) {
    const label = tag || FALLBACK_TAG;
    const pretty = label.startsWith("v") ? label : `v${label}`;
    if (verEl) verEl.textContent = pretty;
    if (heroMeta) {
      heroMeta.textContent = `当前版本 ${pretty} · Windows x64 · 非商业许可`;
    }
    for (const el of [btn, btnHero, btnNav]) {
      if (!el) continue;
      el.href = url;
    }
    if (assetEl) {
      assetEl.textContent = assetName
        ? `安装包：${assetName}`
        : "将打开 Releases 页面选择安装包";
    }
  }

  applyDownload(releasesLatest, FALLBACK_TAG, null);

  fetch(apiLatest, {
    headers: { Accept: "application/vnd.github+json" },
  })
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    })
    .then((data) => {
      const tag = data.tag_name || FALLBACK_TAG;
      const asset = pickAsset(data.assets);
      if (asset?.browser_download_url) {
        applyDownload(asset.browser_download_url, tag, asset.name);
        if (hint) {
          hint.textContent = `已自动定位最新安装包。也可前往 GitHub / Gitee Releases 查看全部附件。`;
        }
      } else {
        applyDownload(data.html_url || releasesLatest, tag, null);
        if (hint) {
          hint.textContent =
            "未找到 .exe 附件，已指向 Releases 页面，请手动选择安装包。";
        }
      }
    })
    .catch(() => {
      if (hint) {
        hint.textContent =
          "未能自动读取最新版本（网络或 API 限制）。请通过下方 GitHub / Gitee Releases 下载。";
      }
      if (assetEl) {
        assetEl.textContent = "自动解析失败，请打开 Releases";
      }
    });

  const reveals = document.querySelectorAll(".reveal");
  if ("IntersectionObserver" in window && reveals.length) {
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-in");
            io.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.18, rootMargin: "0px 0px -6% 0px" },
    );
    reveals.forEach((el) => io.observe(el));
  } else {
    reveals.forEach((el) => el.classList.add("is-in"));
  }
})();
