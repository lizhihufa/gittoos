import type { AuthProvider } from "./types";

export function folderName(path: string): string {
  const parts = path.replace(/[\\/]+$/, "").split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

/** Human-readable hosting platform for a git remote. */
export function labelRemotePlatform(remoteName: string, url = ""): string {
  const u = url.toLowerCase();
  const n = remoteName.toLowerCase();
  if (
    u.includes("github.com") ||
    n === "github" ||
    n.startsWith("github/") ||
    n.startsWith("github-")
  ) {
    return "GitHub";
  }
  if (
    u.includes("gitee.com") ||
    n === "gitee" ||
    n.startsWith("gitee/") ||
    n.startsWith("gitee-")
  ) {
    return "Gitee";
  }
  if (u.includes("gitlab") || n.includes("gitlab")) return "GitLab";
  if (u.includes("bitbucket") || n.includes("bitbucket")) return "Bitbucket";
  if (u.includes("coding.net") || u.includes("tencent.com")) return "CODING";
  return "其他远程";
}

export function remoteHostHint(url: string): string {
  const m = url.match(/@([^/:]+)[:/]|:\/\/([^/]+)/);
  return (m?.[1] || m?.[2] || "").replace(/^www\./, "");
}

export function platformBadgeClass(platform: string): string {
  const key = platform.toLowerCase();
  if (key === "github") return "is-github";
  if (key === "gitee") return "is-gitee";
  if (key === "gitlab") return "is-gitlab";
  return "is-other";
}

export function authProviderFromRemote(
  remoteName: string,
  url = "",
): AuthProvider | null {
  const platform = labelRemotePlatform(remoteName, url);
  if (platform === "GitHub") return "github";
  if (platform === "Gitee") return "gitee";
  return null;
}
