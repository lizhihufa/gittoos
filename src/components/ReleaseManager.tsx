import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { api } from "../api";
import { confirmAction } from "../confirm";
import { t as i18n } from "../i18n";
import { failureLine } from "../statusMessage";
import type { ReleaseItem } from "../types";
import { LiveMarkdownEditor } from "./LiveMarkdownEditor";
import { PlatformToggle } from "./PlatformToggle";

export type ReleasePlatform = "github" | "gitee";

type Props = {
  platform: ReleasePlatform;
  onPlatform: (p: ReleasePlatform) => void;
  owner: string;
  repo: string;
  giteeOwner: string;
  giteeRepo: string;
  defaultTag: string;
  githubLoggedIn: boolean;
  giteeLoggedIn: boolean;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onNotice: (text: string | null) => void;
  onError: (text: string | null) => void;
  onOpenAuth: (provider: "github" | "gitee") => void;
  featureAllowed?: boolean;
  onFeatureDenied?: () => void;
  onConfigureRepo?: () => void;
  progress: { percent: number; label: string } | null;
  locale?: string;
};

/** 去掉标题末尾的版本/Tag，避免「青枝 v1.6.0」这类带回填 */
function stripVersionSuffix(name: string, tag: string): string {
  let text = name.trim();
  const tagName = tag.trim();
  if (tagName) {
    const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    text = text.replace(new RegExp(`\\s*${escaped}\\s*$`, "i"), "").trim();
  }
  text = text
    .replace(/\s*v?\d+\.\d+(?:\.\d+)?(?:[-+][\w.]+)?\s*$/i, "")
    .trim();
  return text;
}

/** 有独立标题时返回标题（不含版本号）；与 Tag 相同或空则视为无标题 */
function releaseTitleOf(rel: ReleaseItem): string | null {
  const name = rel.name.trim();
  const tag = rel.tagName.trim();
  if (!name || name === tag) return null;
  const cleaned = stripVersionSuffix(name, tag);
  if (!cleaned || cleaned === tag) return null;
  return cleaned;
}

function normalizeTag(raw: string, fallback = ""): string {
  const t = (raw.trim() || fallback).replace(/^V/, "v");
  if (!t) return "";
  return t.startsWith("v") ? t : `v${t}`;
}

function tagsMatch(a: string, b: string): boolean {
  const left = a.trim();
  const right = b.trim();
  if (!left || !right) return false;
  if (left === right) return true;
  return normalizeTag(left) === normalizeTag(right);
}

function fileName(path: string): string {
  const parts = path.replace(/\\/g, "/").split("/");
  return parts[parts.length - 1] || path;
}

function buildDownloadTable(
  release: ReleaseItem | null,
  blankLabels: { file: string; size: string; link: string; download: string },
): string {
  const head = `| ${blankLabels.file} | ${blankLabels.size} | ${blankLabels.link} |\n| --- | --- | --- |`;
  if (release && release.assets.length > 0) {
    const rows = release.assets
      .map(
        (a) =>
          `| ${a.name} | ${a.sizeLabel} | [${blankLabels.download}](${a.downloadUrl}) |`,
      )
      .join("\n");
    return `${head}\n${rows}\n`;
  }
  return `${head}\n| Windows x64 |  | [${blankLabels.download}](https://) |\n| Linux amd64 |  | [${blankLabels.download}](https://) |\n`;
}

/** Session cache: first load per platform+repo; refresh only on force or after publish. */
const releaseListCache = new Map<string, ReleaseItem[]>();

function releaseCacheKey(
  platform: ReleasePlatform,
  owner: string,
  repo: string,
): string {
  return `${platform}:${owner.trim()}/${repo.trim()}`.toLowerCase();
}

function invalidateReleaseCache(
  platform: ReleasePlatform,
  owner: string,
  repo: string,
) {
  if (!owner.trim() || !repo.trim()) return;
  releaseListCache.delete(releaseCacheKey(platform, owner, repo));
}

export function ReleaseManager(props: Props) {
  const loc = props.locale || "zh-CN";
  const isGitee = props.platform === "gitee";
  const owner = isGitee ? props.giteeOwner : props.owner;
  const repo = isGitee ? props.giteeRepo : props.repo;
  const loggedIn = isGitee ? props.giteeLoggedIn : props.githubLoggedIn;
  const hostLabel = isGitee ? "Gitee" : "GitHub";
  const otherHostLabel = isGitee ? "GitHub" : "Gitee";
  const otherOwner = isGitee ? props.owner : props.giteeOwner;
  const otherRepo = isGitee ? props.repo : props.giteeRepo;
  const otherLoggedIn = isGitee ? props.githubLoggedIn : props.giteeLoggedIn;
  const canSyncOther =
    Boolean(otherOwner.trim() && otherRepo.trim()) && otherLoggedIn;
  const featureAllowed = props.featureAllowed !== false;
  const bootCache =
    owner.trim() && repo.trim()
      ? releaseListCache.get(releaseCacheKey(props.platform, owner, repo))
      : undefined;

  const [items, setItems] = useState<ReleaseItem[]>(() => bootCache ?? []);
  const [loading, setLoading] = useState(() => !bootCache);
  const [listReady, setListReady] = useState(() => Boolean(bootCache));
  const [listError, setListError] = useState<string | null>(null);
  const [loadPct, setLoadPct] = useState(() => (bootCache ? 100 : 8));
  const [filePath, setFilePath] = useState("");
  const [tag, setTag] = useState("");
  const [tagTouched, setTagTouched] = useState(false);
  const [title, setTitle] = useState("");
  const [titleTouched, setTitleTouched] = useState(false);
  const [notes, setNotes] = useState("");
  const [showNotes, setShowNotes] = useState(false);
  /** Also publish/upsert to the other hosting platform after the primary succeeds. */
  const [syncOther, setSyncOther] = useState(false);
  /** Currently selected Release for update-in-place (from list click / matched tag). */
  const [activeReleaseId, setActiveReleaseId] = useState<number | null>(null);
  /** Tag whose notes body was last seeded into the editor. */
  const notesSeededForTag = useRef<string | null>(null);

  const showLoadOverlay =
    loading ||
    !listReady ||
    Boolean(props.progress) ||
    (props.busy && items.length === 0);
  const overlayPercent = props.progress
    ? Math.max(0, Math.min(100, props.progress.percent))
    : Math.max(0, Math.min(100, loadPct));
  const overlayLabel = props.progress?.label
    ? props.progress.label
    : i18n(loc, "release.loadingList");

  const releaseChart = useMemo(() => {
    const rows = items.slice(0, 8).map((rel) => {
      const bytes = rel.assets.reduce((sum, a) => sum + (a.size || 0), 0);
      return {
        id: rel.id,
        tag: rel.tagName,
        title: releaseTitleOf(rel) || rel.tagName,
        bytes,
        assetCount: rel.assets.length,
      };
    });
    const maxBytes = Math.max(1, ...rows.map((r) => r.bytes));
    const maxAssets = Math.max(1, ...rows.map((r) => r.assetCount));
    return { rows, maxBytes, maxAssets };
  }, [items]);

  const matchedRelease = useMemo(() => {
    if (activeReleaseId != null) {
      const byId = items.find((rel) => rel.id === activeReleaseId);
      if (byId) return byId;
    }
    const tagName = normalizeTag(tag, props.defaultTag);
    if (!tagName) return null;
    return items.find((rel) => tagsMatch(rel.tagName, tagName)) ?? null;
  }, [activeReleaseId, items, tag, props.defaultTag]);

  const isUpdatingRelease = Boolean(matchedRelease);

  function requireFeature(): boolean {
    if (featureAllowed) return true;
    props.onFeatureDenied?.();
    return false;
  }
  const { onError } = props;

  useEffect(() => {
    setTag("");
    setTitle("");
    setTagTouched(false);
    setTitleTouched(false);
    setFilePath("");
    setNotes("");
    setShowNotes(false);
    notesSeededForTag.current = null;
    setActiveReleaseId(null);
    const key = releaseCacheKey(props.platform, owner, repo);
    const cached = owner.trim() && repo.trim() ? releaseListCache.get(key) : undefined;
    setListError(null);
    if (cached) {
      setItems(cached);
      setListReady(true);
      setLoading(false);
      setLoadPct(100);
    } else {
      setItems([]);
      setListReady(false);
      setLoading(true);
      setLoadPct(8);
    }
  }, [owner, repo, props.platform]);

  // Smooth progress while the list is fetching (API has no byte-level progress).
  useEffect(() => {
    if (!loading) return;
    if (props.progress) return;
    setLoadPct((p) => (p < 12 ? 12 : p));
    const id = window.setInterval(() => {
      setLoadPct((p) => {
        if (p >= 92) return p;
        const step = Math.max(1, Math.round((92 - p) * 0.1));
        return Math.min(92, p + step);
      });
    }, 140);
    return () => window.clearInterval(id);
  }, [loading, props.progress]);

  useEffect(() => {
    if (loading || props.progress) return;
    setLoadPct(100);
  }, [loading, props.progress]);

  useEffect(() => {
    if (tagTouched) return;
    if (items.length > 0) {
      setTag(items[0].tagName);
      return;
    }
    if (props.defaultTag) setTag(props.defaultTag);
  }, [items, props.defaultTag, tagTouched]);

  useEffect(() => {
    if (titleTouched) return;
    const tagName = normalizeTag(tag, props.defaultTag);
    if (items.length > 0) {
      const match =
        items.find((rel) => rel.tagName === tagName) ?? items[0] ?? null;
      if (match) {
        setTitle(releaseTitleOf(match) ?? "");
        return;
      }
    }
    if (title.trim()) {
      const cleaned = stripVersionSuffix(title, tagName);
      if (cleaned !== title.trim()) setTitle(cleaned);
    }
  }, [items, tag, props.defaultTag, titleTouched, title]);

  const refresh = useCallback(
    async (opts?: { promptLogin?: boolean; force?: boolean }) => {
      if (!owner.trim() || !repo.trim()) {
        setItems([]);
        setListError(null);
        setLoading(false);
        setListReady(true);
        setLoadPct(100);
        return;
      }
      if (!featureAllowed) {
        setItems([]);
        setListError(null);
        setLoading(false);
        setListReady(true);
        setLoadPct(100);
        if (opts?.promptLogin) props.onFeatureDenied?.();
        return;
      }
      // Listing works without login for public repos; only prompt when user
      // explicitly refreshes while signed out (upload/delete still need auth).
      if (!loggedIn && opts?.promptLogin) {
        props.onOpenAuth(isGitee ? "gitee" : "github");
      }
      const key = releaseCacheKey(props.platform, owner, repo);
      if (!opts?.force) {
        const cached = releaseListCache.get(key);
        if (cached) {
          setItems(cached);
          setListError(null);
          setLoading(false);
          setListReady(true);
          setLoadPct(100);
          return;
        }
      }
      setLoading(true);
      setListError(null);
      setLoadPct((p) => (p < 12 ? 12 : Math.min(p, 40)));
      onError(null);
      try {
        const list = isGitee
          ? await api.listGiteeReleases(owner, repo, 20)
          : await api.listGithubReleases(owner, repo, 20);
        releaseListCache.set(key, list);
        setItems(list);
        setListError(null);
        setLoadPct(100);
      } catch (e) {
        const msg = failureLine(e);
        setListError(msg);
        setItems([]);
        onError(msg);
      } finally {
        setLoading(false);
        setListReady(true);
      }
    },
    [
      owner,
      repo,
      isGitee,
      loggedIn,
      featureAllowed,
      onError,
      props.platform,
      props.onOpenAuth,
      props.onFeatureDenied,
    ],
  );

  useEffect(() => {
    // Soft load: network only when this platform+repo has no session cache yet.
    void refresh();
  }, [refresh]);

  // While notes are open, switching Tag only loads existing notes — never auto-creates.
  useEffect(() => {
    if (!showNotes) return;
    const tagName = normalizeTag(tag, props.defaultTag);
    if (!tagName) return;
    const existing =
      (activeReleaseId != null
        ? items.find((rel) => rel.id === activeReleaseId)
        : null) ??
      items.find((rel) => tagsMatch(rel.tagName, tagName)) ??
      null;
    if (existing) {
      if (activeReleaseId !== existing.id) setActiveReleaseId(existing.id);
      if (notesSeededForTag.current !== existing.tagName) {
        setNotes(existing.body || "");
        notesSeededForTag.current = existing.tagName;
      }
      return;
    }
    if (activeReleaseId != null) setActiveReleaseId(null);
    if (notesSeededForTag.current && tagsMatch(notesSeededForTag.current, tagName)) {
      notesSeededForTag.current = null;
    }
  }, [showNotes, tag, props.defaultTag, items, activeReleaseId]);

  const hasTarget = Boolean(owner.trim() && repo.trim());

  async function pickFile() {
    const selected = await open({
      multiple: false,
      filters: [
        {
          name: i18n(loc, "release.fileFilter"),
          extensions: ["exe", "zip", "msi", "7z", "deb"],
        },
      ],
      title: i18n(loc, "release.pickTitle"),
    });
    if (typeof selected === "string") setFilePath(selected);
  }

  async function upload() {
    if (!hasTarget) {
      props.onError(
        i18n(loc, isGitee ? "release.noGiteeRepo" : "release.noGithubRepo"),
      );
      return;
    }
    if (!filePath.trim()) {
      props.onError(i18n(loc, "release.needFile"));
      return;
    }
    if (!requireFeature()) return;
    if (!loggedIn) {
      props.onOpenAuth(isGitee ? "gitee" : "github");
      return;
    }

    const tagName = normalizeTag(tag, props.defaultTag);
    const releaseTitle =
      stripVersionSuffix(title.trim() || tagName, tagName) || tagName;
    const willSync = syncOther && canSyncOther;
    const ok = await confirmAction(
      `${i18n(loc, "release.uploadTo")} ${owner}/${repo}\n${i18n(loc, "release.title")}: ${releaseTitle}\nTag：${tagName}\n${i18n(loc, "release.file")}: ${fileName(filePath)}\n${i18n(loc, "release.autoCreate")}${
        willSync
          ? `\n${i18n(loc, "release.syncOtherConfirm").replace("{platform}", otherHostLabel)}`
          : ""
      }`,
      {
        title: i18n(loc, "release.uploadConfirm"),
        confirmLabel: i18n(loc, "release.upload"),
      },
    );
    if (!ok) return;
    props.onBusy(true);
    props.onError(null);
    props.onNotice(
      isGitee
        ? i18n(loc, "release.uploadingGitee")
        : i18n(loc, "release.uploadingGithub"),
    );
    try {
      const payload = {
        filePath,
        tag: tagName,
        title: releaseTitle,
        notes: notes.trim() || undefined,
        owner,
        repo,
      };
      const result = isGitee
        ? await api.publishGiteeRelease(payload)
        : await api.publishGithubRelease(payload);

      let syncNote = "";
      if (willSync) {
        props.onNotice(
          i18n(loc, "release.syncingOther").replace("{platform}", otherHostLabel),
        );
        try {
          const syncPayload = {
            filePath,
            tag: tagName,
            title: releaseTitle,
            notes: notes.trim() || undefined,
            owner: otherOwner.trim(),
            repo: otherRepo.trim(),
          };
          const synced = isGitee
            ? await api.publishGithubRelease(syncPayload)
            : await api.publishGiteeRelease(syncPayload);
          syncNote = `；${otherHostLabel} ${synced.assetName}`;
        } catch (syncErr) {
          props.onError(
            `${i18n(loc, "release.primaryOkSyncFail").replace("{platform}", otherHostLabel)}：${failureLine(syncErr)}`,
          );
          props.onNotice(
            `${i18n(loc, "release.uploaded")} ${result.assetName} → ${result.tagName}`,
          );
          setFilePath("");
          invalidateReleaseCache(props.platform, owner, repo);
          await refresh({ force: true });
          return;
        }
        invalidateReleaseCache(
          isGitee ? "github" : "gitee",
          otherOwner,
          otherRepo,
        );
      }

      props.onNotice(
        `${i18n(loc, "release.uploaded")} ${result.assetName} → ${result.tagName}${syncNote}`,
      );
      setFilePath("");
      invalidateReleaseCache(props.platform, owner, repo);
      await refresh({ force: true });
    } catch (e) {
      props.onNotice(null);
      props.onError(failureLine(e));
    } finally {
      props.onBusy(false);
    }
  }

  function releaseApiError(e: unknown): string {
    const raw = String(e ?? "").replace(/^Error:\s*/i, "").trim();
    // Always surface Gitee/GitHub Release API detail (do not compress away).
    if (/Gitee|GitHub|Release|仓库|权限|HTTP|form HTTP|target=/i.test(raw)) {
      return raw.length <= 360 ? raw : `${raw.slice(0, 360)}…`;
    }
    return failureLine(e);
  }

  async function openNotesPanel() {
    if (showNotes) {
      setShowNotes(false);
      return;
    }
    // Open editor only — do not auto-create. Save decides update vs create.
    const tagName = normalizeTag(tag, props.defaultTag);
    const existing =
      matchedRelease ??
      (tagName
        ? items.find((rel) => tagsMatch(rel.tagName, tagName)) ?? null
        : null);
    if (existing) {
      setActiveReleaseId(existing.id);
      if (notesSeededForTag.current !== existing.tagName) {
        setNotes(existing.body || "");
        notesSeededForTag.current = existing.tagName;
      }
    }
    setShowNotes(true);
  }

  async function saveNotes() {
    if (!hasTarget) {
      props.onError(
        i18n(loc, isGitee ? "release.noGiteeRepo" : "release.noGithubRepo"),
      );
      return;
    }
    const tagName = normalizeTag(tag, props.defaultTag);
    if (!tagName) {
      props.onError(i18n(loc, "release.needTag"));
      return;
    }
    if (!requireFeature()) return;
    if (!loggedIn) {
      props.onOpenAuth(isGitee ? "gitee" : "github");
      return;
    }

    const existing =
      matchedRelease ??
      items.find((rel) => tagsMatch(rel.tagName, tagName)) ??
      null;
    const updating = Boolean(existing);
    const saveTag = existing?.tagName || tagName;
    const releaseTitle =
      stripVersionSuffix(title.trim() || saveTag, saveTag) || saveTag;
    const body = notes.trim();

    const ok = await confirmAction(
      `${i18n(
        loc,
        updating ? "release.updateNotesAsk" : "release.createNotesAsk",
      )} ${owner}/${repo}\n${i18n(loc, "release.title")}: ${releaseTitle}\nTag：${saveTag}`,
      {
        title: i18n(
          loc,
          updating ? "release.updateNotesConfirm" : "release.createNotesConfirm",
        ),
        confirmLabel: i18n(
          loc,
          updating ? "release.updateNotes" : "release.createNotes",
        ),
      },
    );
    if (!ok) return;

    props.onBusy(true);
    props.onError(null);
    props.onNotice(
      i18n(loc, updating ? "release.updatingNotes" : "release.savingNotes"),
    );
    try {
      const payload = {
        tag: saveTag,
        title: releaseTitle,
        notes: body,
        owner,
        repo,
        releaseId: existing?.id ?? null,
      };
      const result = isGitee
        ? await api.upsertGiteeReleaseNotes(payload)
        : await api.upsertGithubReleaseNotes(payload);
      notesSeededForTag.current = result.tagName;
      if (!result.created) {
        setActiveReleaseId(existing?.id ?? activeReleaseId);
      }

      props.onNotice(
        `${result.created ? i18n(loc, "release.notesCreated") : i18n(loc, "release.notesSaved")} → ${result.tagName}`,
      );
      setShowNotes(true);
      await refresh({ force: true });
    } catch (e) {
      props.onNotice(null);
      props.onError(releaseApiError(e));
    } finally {
      props.onBusy(false);
    }
  }

  async function removeAsset(release: ReleaseItem, assetId: number, name: string) {
    if (!requireFeature()) return;
    if (!loggedIn) {
      props.onOpenAuth(isGitee ? "gitee" : "github");
      return;
    }
    const ok = await confirmAction(
      `${i18n(loc, "release.deleteAssetAsk")} ${release.tagName}「${name}」？`,
      {
        title: i18n(loc, "release.deleteAsset"),
        danger: true,
        confirmLabel: i18n(loc, "release.delete"),
      },
    );
    if (!ok) return;
    props.onBusy(true);
    try {
      if (isGitee) {
        await api.deleteGiteeReleaseAsset(release.id, assetId, owner, repo);
      } else {
        await api.deleteGithubReleaseAsset(assetId, owner, repo);
      }
      props.onNotice(`${i18n(loc, "release.deletedAsset")} ${name}`);
      await refresh({ force: true });
    } catch (e) {
      props.onError(failureLine(e));
    } finally {
      props.onBusy(false);
    }
  }

  async function removeRelease(release: ReleaseItem) {
    if (!requireFeature()) return;
    if (!loggedIn) {
      props.onOpenAuth(isGitee ? "gitee" : "github");
      return;
    }
    const ok = await confirmAction(
      `${i18n(loc, "release.deleteReleaseAsk")}「${release.tagName}」？\n${i18n(loc, "release.keepTag")}`,
      {
        title: i18n(loc, "release.deleteRelease"),
        danger: true,
        confirmLabel: i18n(loc, "release.delete"),
      },
    );
    if (!ok) return;
    props.onBusy(true);
    try {
      if (isGitee) {
        await api.deleteGiteeRelease(release.id, owner, repo);
      } else {
        await api.deleteGithubRelease(release.id, owner, repo);
      }
      // Prevent reopen/ensure from recreating the just-deleted tag.
      if (notesSeededForTag.current === release.tagName) {
        notesSeededForTag.current = null;
      }
      if (activeReleaseId === release.id) {
        setActiveReleaseId(null);
      }
      if (
        (activeReleaseId === release.id ||
          tagsMatch(normalizeTag(tag, props.defaultTag), release.tagName)) &&
        showNotes
      ) {
        setShowNotes(false);
      }
      props.onNotice(`${i18n(loc, "release.deletedRelease")} ${release.tagName}`);
      await refresh({ force: true });
    } catch (e) {
      props.onError(releaseApiError(e));
    } finally {
      props.onBusy(false);
    }
  }

  return (
    <div className="panel pad-block release-manager">
      {showLoadOverlay ? (
        <div
          className="release-loading"
          role="status"
          aria-live="polite"
          aria-busy="true"
        >
          <div className="release-loading-card">
            <p className="release-loading-title">
              {i18n(loc, "release.loadingPage")}
            </p>
            <p className="release-loading-label">{overlayLabel}</p>
            <div className="release-loading-progress">
              <div className="release-loading-progress-head">
                <span>{hostLabel}</span>
                <span>{overlayPercent}%</span>
              </div>
              <div className="release-loading-track" aria-hidden>
                <i style={{ width: `${overlayPercent}%` }} />
              </div>
            </div>
          </div>
        </div>
      ) : null}

      <div className="overview-toolbar">
        <PlatformToggle
          role="tablist"
          aria-label="Release platform"
          value={props.platform}
          disabled={loading}
          onChange={props.onPlatform}
          options={[
            { id: "github", label: "GitHub" },
            { id: "gitee", label: "Gitee" },
          ]}
        />
      </div>

      <div className="release-bar">
        <label className="release-field release-field-title">
          <span>{i18n(loc, "release.title")}</span>
          <input
            value={title}
            onChange={(e) => {
              setTitleTouched(true);
              setTitle(e.target.value);
            }}
            placeholder={i18n(loc, "release.titlePh")}
            disabled={props.busy}
          />
        </label>
        <label className="release-field">
          <span>Tag</span>
          <input
            value={tag}
            onChange={(e) => {
              const next = e.target.value;
              setTagTouched(true);
              setTag(next);
              if (activeReleaseId != null) {
                const selected = items.find((rel) => rel.id === activeReleaseId);
                if (selected && !tagsMatch(selected.tagName, next)) {
                  setActiveReleaseId(null);
                }
              }
            }}
            placeholder={items[0]?.tagName || props.defaultTag || "v1.0.0"}
            disabled={props.busy}
          />
        </label>

        <div className="release-actions" role="group" aria-label="Release">
          <button
            type="button"
            className="pane-btn pane-btn--soft"
            disabled={props.busy || !hasTarget}
            onClick={() => void pickFile()}
          >
            {i18n(loc, "release.pick")}
          </button>
          <button
            type="button"
            className="pane-btn pane-btn--primary"
            disabled={props.busy || !hasTarget || !filePath}
            onClick={() => void upload()}
            title={`${i18n(loc, "release.upload")} ${hostLabel}`}
          >
            {i18n(loc, "release.upload")}
          </button>
          <span className="release-actions-split" aria-hidden />
          <button
            type="button"
            className="pane-btn pane-btn--ghost"
            disabled={props.busy || loading || !hasTarget}
            onClick={() => void refresh({ promptLogin: true, force: true })}
          >
            {loading ? i18n(loc, "release.refreshing") : i18n(loc, "release.refresh")}
          </button>
          <button
            type="button"
            className={`pane-btn pane-btn--ghost${showNotes ? " is-on" : ""}`}
            disabled={props.busy}
            onClick={() => void openNotesPanel()}
            title={i18n(loc, "release.notesOpenHint")}
          >
            {showNotes ? i18n(loc, "release.hideNotes") : i18n(loc, "release.notes")}
          </button>
        </div>
      </div>

      <div className="release-toolbar-meta">
        <span className="muted small" title={filePath || undefined}>
          {!hasTarget
            ? i18n(loc, isGitee ? "release.noGiteeRepo" : "release.noGithubRepo")
            : filePath
              ? fileName(filePath)
              : `${hostLabel} ${owner}/${repo}${
                  loggedIn ? "" : ` · ${i18n(loc, "release.needLoginHint")}`
                }${
                  isUpdatingRelease && matchedRelease
                    ? ` · ${i18n(loc, "release.updateNotes")} ${matchedRelease.tagName}`
                    : ""
                }`}
        </span>
        <label
          className={`release-sync-other${canSyncOther ? "" : " is-disabled"}`}
          title={
            canSyncOther
              ? i18n(loc, "release.syncOtherHint").replace(
                  "{platform}",
                  otherHostLabel,
                )
              : i18n(loc, "release.syncOtherNeed").replace(
                  "{platform}",
                  otherHostLabel,
                )
          }
        >
          <input
            type="checkbox"
            checked={syncOther && canSyncOther}
            disabled={props.busy || !canSyncOther}
            onChange={(e) => setSyncOther(e.target.checked)}
          />
          <span>
            {i18n(loc, "release.syncOther").replace("{platform}", otherHostLabel)}
          </span>
        </label>
        {!hasTarget && props.onConfigureRepo ? (
          <button
            type="button"
            className="pane-btn pane-btn--soft pane-btn--sm"
            onClick={props.onConfigureRepo}
          >
            {i18n(loc, "release.goSettings")}
          </button>
        ) : null}
      </div>

      {showNotes && (
        <div className="release-notes-block">
          <LiveMarkdownEditor
            value={notes}
            onChange={(next) => {
              setNotes(next);
              notesSeededForTag.current =
                matchedRelease?.tagName ||
                normalizeTag(tag, props.defaultTag) ||
                null;
            }}
            disabled={props.busy}
            placeholder={i18n(loc, "release.notesPh")}
            locale={loc}
            buildTable={() =>
              buildDownloadTable(matchedRelease, {
                file: i18n(loc, "release.file"),
                size: i18n(loc, "release.tableSize"),
                link: i18n(loc, "release.tableLink"),
                download: i18n(loc, "release.download"),
              })
            }
          />
          <div className="release-notes-actions">
            <button
              type="button"
              className="pane-btn pane-btn--primary"
              disabled={props.busy || !hasTarget}
              onClick={() => void saveNotes()}
              title={`${i18n(
                loc,
                isUpdatingRelease ? "release.updateNotes" : "release.createNotes",
              )} · ${hostLabel}`}
            >
              {i18n(
                loc,
                isUpdatingRelease ? "release.updateNotes" : "release.createNotes",
              )}
            </button>
          </div>
        </div>
      )}

      {props.progress && !showLoadOverlay ? (
        <div className="about-progress release-progress">
          <div className="about-progress-head">
            <span>{props.progress.label}</span>
            <span>{props.progress.percent}%</span>
          </div>
          <div className="about-progress-bar">
            <i style={{ width: `${props.progress.percent}%` }} />
          </div>
        </div>
      ) : null}

      {releaseChart.rows.length > 0 ? (
        <div className="release-chart">
          <h5>{i18n(loc, "release.chartTitle")}</h5>
          <ul className="release-chart-list">
            {releaseChart.rows.map((row) => (
              <li key={row.id}>
                <div className="release-chart-meta">
                  <strong title={row.title}>{row.tag}</strong>
                  <span className="muted small">
                    {row.assetCount} ·{" "}
                    {row.bytes < 1024 * 1024
                      ? `${(row.bytes / 1024).toFixed(0)} KB`
                      : `${(row.bytes / (1024 * 1024)).toFixed(1)} MB`}
                  </span>
                </div>
                <div className="release-chart-track" title="资产总大小">
                  <i
                    style={{
                      width: `${(row.bytes / releaseChart.maxBytes) * 100}%`,
                    }}
                  />
                </div>
                <div className="release-chart-track is-count" title="资产数量">
                  <i
                    style={{
                      width: `${(row.assetCount / releaseChart.maxAssets) * 100}%`,
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
          <p className="muted small">{i18n(loc, "release.chartHint")}</p>
        </div>
      ) : null}

      <ul className="record-list">
        {items.length === 0 && !loading && listError && (
          <li className="pad release-list-error">
            <p className="muted">{i18n(loc, "release.loadFailed")}</p>
            <p className="muted small" title={listError}>
              {listError.length > 220 ? `${listError.slice(0, 220)}…` : listError}
            </p>
            <button
              type="button"
              className="pane-btn pane-btn--soft pane-btn--sm"
              disabled={props.busy || loading}
              onClick={() => void refresh({ force: true })}
            >
              {i18n(loc, "release.retry")}
            </button>
          </li>
        )}
        {items.length === 0 && !loading && !listError && (
          <li className="muted pad">{i18n(loc, "release.empty")}</li>
        )}
        {items.map((rel) => {
          const relTitle = releaseTitleOf(rel);
          return (
            <li key={rel.id} className="release-group">
              <div className="stash-row release-row">
                <button
                  type="button"
                  className="release-row-main release-row-pick"
                  title={i18n(loc, "release.fillForm")}
                  onClick={() => {
                    setActiveReleaseId(rel.id);
                    setTag(rel.tagName);
                    setTagTouched(true);
                    setTitle(relTitle ?? "");
                    setTitleTouched(true);
                    setNotes(rel.body || "");
                    notesSeededForTag.current = rel.tagName;
                    setShowNotes(true);
                  }}
                >
                  <strong>{relTitle || rel.tagName}</strong>
                  {relTitle ? (
                    <span className="release-row-tag">{rel.tagName}</span>
                  ) : null}
                  {rel.publishedAt ? (
                    <span className="muted small">
                      {rel.publishedAt.replace("T", " ").slice(0, 16)}
                    </span>
                  ) : null}
                </button>
                <span className="row-actions release-row-actions">
                  <button
                    type="button"
                    className="pane-btn pane-btn--soft pane-btn--sm"
                    onClick={() => void openUrl(rel.htmlUrl)}
                  >
                    {i18n(loc, "release.open")}
                  </button>
                  <button
                    type="button"
                    className="pane-btn pane-btn--danger pane-btn--sm"
                    disabled={props.busy || !loggedIn}
                    onClick={() => void removeRelease(rel)}
                  >
                    {i18n(loc, "release.delete")}
                  </button>
                </span>
              </div>
              {rel.assets.length === 0 ? (
                <div className="muted small release-asset-empty">
                  {i18n(loc, "release.noAssets")}
                </div>
              ) : (
                rel.assets.map((asset) => (
                  <div
                    key={`${asset.id}-${asset.name}-${asset.downloadUrl}`}
                    className="stash-row release-asset-row"
                  >
                    <span className="release-asset-name" title={asset.name}>
                      {asset.name}
                      <span className="muted small"> {asset.sizeLabel}</span>
                    </span>
                    <span className="row-actions release-row-actions">
                      <button
                        type="button"
                        className="pane-btn pane-btn--soft pane-btn--sm"
                        onClick={() => void openUrl(asset.downloadUrl)}
                      >
                        {i18n(loc, "release.download")}
                      </button>
                      <button
                        type="button"
                        className="pane-btn pane-btn--danger pane-btn--sm"
                        disabled={props.busy || !loggedIn || asset.id <= 0}
                        title={
                          asset.id <= 0
                            ? i18n(loc, "release.needLoginHint")
                            : undefined
                        }
                        onClick={() =>
                          void removeAsset(rel, asset.id, asset.name)
                        }
                      >
                        {i18n(loc, "release.delete")}
                      </button>
                    </span>
                  </div>
                ))
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
