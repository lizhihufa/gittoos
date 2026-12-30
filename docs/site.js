(() => {
  const OWNER = "lizhihufa";
  const REPO = "gittoos";
  const FALLBACK = "v0.1.5";
  const githubReleasesUrl = `https://github.com/${OWNER}/${REPO}/releases/latest`;
  const giteeReleasesUrl = `https://gitee.com/${OWNER}/${REPO}/releases`;
  const githubApiUrl = `https://api.github.com/repos/${OWNER}/${REPO}/releases/latest`;
  const giteeApiUrl = `https://gitee.com/api/v5/repos/${OWNER}/${REPO}/releases/latest`;
  const giteeListUrl = `https://gitee.com/api/v5/repos/${OWNER}/${REPO}/releases?page=1&per_page=1`;

  const year = document.getElementById("year");
  if (year) year.textContent = String(new Date().getFullYear());

  /* OS tabs in hero */
  const osTabs = document.querySelectorAll(".os-tab");
  const panels = document.querySelectorAll("[data-panel]");
  osTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const os = tab.getAttribute("data-os");
      osTabs.forEach((t) => {
        const on = t === tab;
        t.classList.toggle("is-active", on);
        t.setAttribute("aria-selected", on ? "true" : "false");
      });
      panels.forEach((p) => {
        p.classList.toggle("is-hidden", p.getAttribute("data-panel") !== os);
      });
    });
  });

  /* Scene tabs */
  const sceneTabs = document.querySelectorAll(".scene-tab");
  const scenePanels = document.querySelectorAll("[data-scene-panel]");
  sceneTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const id = tab.getAttribute("data-scene");
      sceneTabs.forEach((t) => t.classList.toggle("is-active", t === tab));
      scenePanels.forEach((p) => {
        p.classList.toggle(
          "is-active",
          p.getAttribute("data-scene-panel") === id,
        );
      });
    });
  });

  function setHref(ids, url) {
    for (const id of ids) {
      const el = document.getElementById(id);
      if (el) el.href = url;
    }
  }

  function markFallback(ids, isFallback) {
    for (const id of ids) {
      const el = document.getElementById(id);
      if (!el) continue;
      el.classList.toggle("is-fallback", isFallback);
      if (isFallback) {
        el.setAttribute("data-fallback", "releases");
      } else {
        el.removeAttribute("data-fallback");
      }
    }
  }

  function pick(assets, pred) {
    if (!Array.isArray(assets)) return null;
    return assets.find((a) => pred(String(a.name || "").toLowerCase())) || null;
  }

  function normalizeAssets(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.map((a) => ({
      name: a.name || "",
      browser_download_url: a.browser_download_url || a.browserDownloadUrl || "",
    }));
  }

  function applyAssets(tag, assets, releasesUrl) {
    const pretty = (tag || FALLBACK).startsWith("v")
      ? tag || FALLBACK
      : `v${tag || FALLBACK}`;
    const ver = document.getElementById("ver-label");
    if (ver) ver.textContent = pretty;

    const light = pick(
      assets,
      (n) => n.endsWith(".exe") && n.includes("setup-light"),
    );
    const full =
      pick(assets, (n) => n.endsWith(".exe") && n.includes("setup-full")) ||
      pick(
        assets,
        (n) =>
          n.endsWith(".exe") &&
          n.includes("setup") &&
          !n.includes("setup-light") &&
          !n.includes("webview"),
      );
    const deb = pick(assets, (n) => n.endsWith(".deb"));

    const lightUrl = light?.browser_download_url || releasesUrl;
    const fullUrl = full?.browser_download_url || releasesUrl;
    const debUrl = deb?.browser_download_url || releasesUrl;

    setHref(["dl-win-light", "dl2-win-light"], lightUrl);
    setHref(["dl-win-full", "dl2-win-full"], fullUrl);
    setHref(["dl-linux-deb", "dl2-linux-deb"], debUrl);
    setHref(["dl-linux-all", "dl2-linux-all"], releasesUrl);

    markFallback(["dl-win-light", "dl2-win-light"], !light);
    markFallback(["dl-win-full", "dl2-win-full"], !full);
    markFallback(["dl-linux-deb", "dl2-linux-deb"], !deb);
    markFallback(["dl-linux-all", "dl2-linux-all"], true);

    const bits = [];
    if (light) bits.push(`便携版 ${light.name}`);
    if (full) bits.push(`完整版 ${full.name}`);
    if (deb) bits.push(`Deb ${deb.name}`);

    const hint = document.getElementById("asset-hint");
    const resolved = document.getElementById("resolved-assets");
    if (bits.length) {
      if (hint) hint.textContent = "已匹配最新 Release 附件";
      if (resolved) resolved.textContent = bits.join(" ｜ ");
    } else {
      if (hint) hint.textContent = "未解析到附件，按钮将打开 Releases 页";
      if (resolved) {
        resolved.textContent =
          "当前 Release 暂无匹配文件名（*-setup-light.exe / *-setup-full.exe / *.deb），请到 Releases 手动选择。";
      }
    }
  }

  applyAssets(FALLBACK, [], githubReleasesUrl);

  function fetchJson(url, headers) {
    return fetch(url, { headers: headers || {} }).then((r) => {
      if (!r.ok) throw new Error(String(r.status));
      return r.json();
    });
  }

  function fromGithub(data) {
    applyAssets(
      data.tag_name,
      normalizeAssets(data.assets || []),
      githubReleasesUrl,
    );
  }

  function fromGitee(data) {
    const rel = Array.isArray(data) ? data[0] : data;
    if (!rel) throw new Error("empty");
    applyAssets(
      rel.tag_name,
      normalizeAssets(rel.assets || []),
      giteeReleasesUrl,
    );
  }

  fetchJson(githubApiUrl, { Accept: "application/vnd.github+json" })
    .then(fromGithub)
    .catch(() =>
      fetchJson(giteeApiUrl)
        .then(fromGitee)
        .catch(() =>
          fetchJson(giteeListUrl)
            .then(fromGitee)
            .catch(() => {
              applyAssets(FALLBACK, [], githubReleasesUrl);
              const hint = document.getElementById("asset-hint");
              if (hint) {
                hint.textContent =
                  "无法自动读取版本，按钮将打开 Releases 页（GitHub / Gitee）";
              }
              const resolved = document.getElementById("resolved-assets");
              if (resolved) {
                resolved.textContent = `GitHub：${githubReleasesUrl} ｜ Gitee：${giteeReleasesUrl}`;
              }
            }),
        ),
    );
})();
