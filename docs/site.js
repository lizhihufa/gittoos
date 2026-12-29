(() => {
  const OWNER = "lizhihufa";
  const REPO = "gittoos";
  const FALLBACK_TAG = "v0.1.5";
  const releasesLatest = `https://github.com/${OWNER}/${REPO}/releases/latest`;
  const apiLatest = `https://api.github.com/repos/${OWNER}/${REPO}/releases/latest`;

  const btn = document.getElementById("btn-download");
  const btnHero = document.getElementById("btn-download-hero");
  const verEl = document.getElementById("dl-version");
  const heroMeta = document.getElementById("hero-meta");
  const hint = document.getElementById("dl-hint");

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
        (x.n.includes("setup") || x.n.includes("青枝") || x.n.includes("qingzhi")),
    );
    if (setup) return setup.a;
    return names.find((x) => x.n.endsWith(".exe"))?.a || null;
  }

  function applyDownload(url, tag) {
    const label = tag || FALLBACK_TAG;
    if (verEl) verEl.textContent = label.startsWith("v") ? label : `v${label}`;
    if (heroMeta) {
      heroMeta.textContent = `当前版本 ${verEl ? verEl.textContent : label} · Windows x64`;
    }
    if (btn) {
      btn.href = url;
      btn.removeAttribute("download");
    }
    if (btnHero) {
      btnHero.href = url;
      btnHero.removeAttribute("download");
    }
  }

  applyDownload(releasesLatest, FALLBACK_TAG);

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
        applyDownload(asset.browser_download_url, tag);
        if (hint) {
          hint.textContent = `已定位最新安装包：${asset.name}`;
        }
      } else {
        applyDownload(data.html_url || releasesLatest, tag);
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
    });
})();
