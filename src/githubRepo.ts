/** Strip all trailing `.git` segments from a repo name (API paths never include it). */
export function stripGitSuffix(repo: string): string {
  let r = repo.trim();
  while (/\.git$/i.test(r)) {
    r = r.slice(0, -4);
  }
  return r;
}

/**
 * Collapse accidental `…/repo.git.git` (and more) down to a single `.git`.
 * Leaves bare SSH / path URLs without a `.git` suffix unchanged.
 */
export function normalizeRemoteUrl(url: string): string {
  let u = url.trim().replace(/\/+$/, "");
  if (!u) return u;
  let gitCount = 0;
  while (/\.git$/i.test(u)) {
    u = u.slice(0, -4);
    gitCount += 1;
  }
  if (gitCount > 0) {
    return `${u}.git`;
  }
  return u;
}

function ownerRepo(
  owner: string,
  repo: string,
): { owner: string; repo: string } | null {
  const o = owner.trim();
  const r = stripGitSuffix(repo.trim());
  if (!o || !r) return null;
  return { owner: o, repo: r };
}

/** Parse GitHub owner/repo from HTTPS, SSH, or owner/repo text. */
export function parseGithubOwnerRepo(
  input: string | null | undefined,
): { owner: string; repo: string } | null {
  const raw = (input ?? "").trim();
  if (!raw) return null;

  const slash = raw.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/i);
  if (slash) {
    // Bare owner/repo is ambiguous — treat as GitHub-style when no host hint.
    return ownerRepo(slash[1], slash[2]);
  }

  const https = raw.match(
    /github\.com[/:]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:[/?#]|$)/i,
  );
  if (https) {
    return ownerRepo(https[1], https[2]);
  }

  return null;
}

/** Parse Gitee owner/repo from HTTPS, SSH, or owner/repo text. */
export function parseGiteeOwnerRepo(
  input: string | null | undefined,
): { owner: string; repo: string } | null {
  const raw = (input ?? "").trim();
  if (!raw) return null;

  const hosted = raw.match(
    /gitee\.com[/:]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:[/?#]|$)/i,
  );
  if (hosted) {
    return ownerRepo(hosted[1], hosted[2]);
  }

  // Bare owner/repo only when caller already knows it's Gitee (settings override).
  const slash = raw.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/i);
  if (slash) {
    return ownerRepo(slash[1], slash[2]);
  }

  return null;
}

export function formatGithubOwnerRepo(owner: string, repo: string): string {
  return `${owner}/${repo}`;
}

export const formatOwnerRepo = formatGithubOwnerRepo;
