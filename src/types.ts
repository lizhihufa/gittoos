export interface GitInfo {
  path: string;
  version: string;
}

export interface FileChange {
  path: string;
  status: string;
  staged: boolean;
  unstaged: boolean;
  untracked: boolean;
  conflicted: boolean;
}

export interface LargeFileInfo {
  path: string;
  size: number;
  sizeLabel: string;
}

export interface RepoStatus {
  path: string;
  branch: string;
  isDetached: boolean;
  ahead: number;
  behind: number;
  /** Ongoing operation: "merge" | "cherry-pick" | "rebase" | "revert" | "" */
  operation: string;
  changes: FileChange[];
}

export interface RemoteInfo {
  name: string;
  url: string;
}

export interface Identity {
  name: string;
  email: string;
}

export interface CommitInfo {
  hash: string;
  shortHash: string;
  author: string;
  date: string;
  subject: string;
  /** Space-separated parent hashes. */
  parents?: string;
  /** Decoration from git log %d. */
  refs?: string;
}

export interface StashInfo {
  index: number;
  message: string;
}

export interface TagRemotePresence {
  remote: string;
  platform: string;
  tip: string;
}

export interface TagInfo {
  name: string;
  tip: string;
  /** Present in local refs/tags. */
  local?: boolean;
  /** Remotes that currently have this tag. */
  remotes?: TagRemotePresence[];
}

export interface ReflogInfo {
  index: number;
  hash: string;
  shortHash: string;
  /** e.g. HEAD@{0} */
  selector: string;
  /** Reflog action (`%gs`), e.g. commit: … / checkout: moving from … */
  action?: string;
  date: string;
  /** Underlying commit subject */
  subject: string;
}

export interface BranchInfo {
  name: string;
  isCurrent: boolean;
  upstream: string | null;
  tip: string;
}

export interface RemoteBranchInfo {
  name: string;
  remote: string;
  branch: string;
  tip: string;
  hasLocal: boolean;
}

export interface RepoCore {
  status: RepoStatus;
  branches: BranchInfo[];
  remoteBranches: RemoteBranchInfo[];
  identity: Identity;
  remotes: RemoteInfo[];
}

export interface RepoExtras {
  commits: CommitInfo[];
  stashes: StashInfo[];
  tags: TagInfo[];
}

export interface RepoSnapshot {
  status: RepoStatus;
  branches: BranchInfo[];
  remoteBranches: RemoteBranchInfo[];
  commits: CommitInfo[];
  stashes: StashInfo[];
  tags: TagInfo[];
  identity: Identity;
  remotes: RemoteInfo[];
}

export type AuthProvider = "github" | "gitee";

export interface PlatformContributor {
  login: string;
  contributions: number;
}

export interface PlatformLanguageShare {
  name: string;
  bytes: number;
  percent: number;
}

export interface PlatformWorkflowRun {
  name: string;
  status: string;
  conclusion: string;
  createdAt: string;
  htmlUrl: string;
}

export interface PlatformRepoStats {
  platform: string;
  owner: string;
  repo: string;
  fullName: string;
  description: string;
  stars: number;
  forks: number;
  watchers: number;
  openIssues: number;
  openPrs: number;
  defaultBranch: string;
  language: string;
  privateRepo: boolean;
  htmlUrl: string;
  pushedAt: string;
  languages: PlatformLanguageShare[];
  contributors: PlatformContributor[];
  workflowRuns: PlatformWorkflowRun[];
}

export interface AccountSummary {
  id: string;
  login: string;
  name: string;
  avatarUrl: string;
  active: boolean;
}

export interface ProviderStatus {
  provider: AuthProvider | string;
  loggedIn: boolean;
  login: string;
  name: string;
  avatarUrl: string;
  clientId: string;
  hasClientId: boolean;
  hasClientSecret: boolean;
  /** Saved token existed but validation failed and was cleared. */
  sessionExpired?: boolean;
  accounts?: AccountSummary[];
  /** Effective Client ID available (saved or built-in). */
  oauthReady?: boolean;
  usingBuiltinOauth?: boolean;
}

export interface SshKeyInfo {
  path: string;
  publicKey: string;
  fingerprint: string;
}

export interface SshStatus {
  sshDir: string;
  keys: SshKeyInfo[];
  hasAgent: boolean;
  tip: string;
}

export interface SshTestResult {
  ok: boolean;
  message: string;
}

export interface AuthAccounts {
  github: ProviderStatus;
  gitee: ProviderStatus;
}

export interface SystemCredentialEntry {
  provider: AuthProvider | string;
  account: string;
  source: string;
  preferred: boolean;
}

export interface SystemCredentials {
  entries: SystemCredentialEntry[];
  preferredGithub: string;
  tip: string;
}

export interface OauthBegin {
  provider: string;
  authUrl: string;
  redirectUri: string;
  state: string;
}

export interface GithubDeviceStart {
  userCode: string;
  verificationUri: string;
  deviceCode: string;
  interval: number;
  expiresIn: number;
}

export interface GithubDevicePollResult {
  status: string;
  message: string;
  account?: ProviderStatus;
}

export interface UpdateInfo {
  updateAvailable: boolean;
  currentVersion: string;
  latestVersion: string;
  tagName: string;
  name: string;
  body: string;
  htmlUrl: string;
  assetName: string;
  assetUrl: string;
  assetSize: number;
  owner: string;
  repo: string;
  /** `web` | `delta` | `installer` (C / B / A) */
  channel: "web" | "delta" | "installer" | string;
  minNativeVersion: string;
  sha256: string;
  frontendVersion: string;
  fromVersion: string;
  baseSha256: string;
  resultSha256: string;
  fallbackAssetName: string;
  fallbackAssetUrl: string;
}

export interface HotwebStatus {
  active: boolean;
  version: string;
  minNativeVersion: string;
  root: string;
}

export interface PublishResult {
  tagName: string;
  htmlUrl: string;
  assetName: string;
}

export interface UpsertReleaseNotesResult {
  tagName: string;
  htmlUrl: string;
  created: boolean;
}

export interface HostingRepo {
  provider: string;
  name: string;
  fullName: string;
  htmlUrl: string;
  cloneUrl: string;
  created: boolean;
}

export interface ReleaseAssetInfo {
  id: number;
  name: string;
  size: number;
  sizeLabel: string;
  downloadUrl: string;
}

export interface ReleaseItem {
  id: number;
  tagName: string;
  name: string;
  body: string;
  htmlUrl: string;
  publishedAt: string;
  assets: ReleaseAssetInfo[];
}

export type WikiPlatform = "github" | "gitee";

export interface GithubPagesStatus {
  enabled: boolean;
  url: string;
  htmlUrl: string;
  status: string;
  cname: string;
  buildType: string;
  sourceBranch: string;
  sourcePath: string;
  public: boolean;
  httpsEnforced: boolean;
  latestBuildStatus: string;
  latestBuildUrl: string;
  hasToken: boolean;
}

export interface WikiStatus {
  platform: string;
  owner: string;
  repo: string;
  localPath: string;
  cloned: boolean;
  dirty: boolean;
  pageCount: number;
  webUrl: string;
  hasToken: boolean;
}

export interface WikiPageInfo {
  name: string;
  slug: string;
  path: string;
}

export interface ActionsMirrorSetup {
  workflowPath: string;
  workflowWritten: boolean;
  workflowExists: boolean;
  reverseWorkflowPath: string;
  reverseWorkflowWritten: boolean;
  reverseWorkflowExists: boolean;
  giteeUrl: string;
  giteeFullName: string;
  githubOwner: string;
  githubRepo: string;
  secretsUrl: string;
  secretConfigured: boolean;
  pushed: boolean;
  message: string;
}

export interface ActionsMirrorStatus {
  workflowExists: boolean;
  workflowPath: string;
  reverseWorkflowExists: boolean;
  reverseWorkflowPath: string;
  hasGiteeRemote: boolean;
  githubOwner: string;
  githubRepo: string;
  giteeFullName: string;
  secretsUrl: string;
}

export interface ActionsMirrorHealth {
  githubOwner: string;
  githubRepo: string;
  giteeFullName: string;
  forwardLocal: boolean;
  reverseLocal: boolean;
  forwardRemote: boolean;
  reverseRemote: boolean;
  secretsOk: boolean;
  giteeRemoteOk: boolean;
  ok: boolean;
  /** "ok" | "warn" | "error" */
  level: string;
  detail: string;
}

export type CollabPlatform = "github" | "gitee";
export type CollabTab = "members" | "prs" | "issues" | "board";

export interface Collaborator {
  login: string;
  name: string;
  avatarUrl: string;
  permission: string;
  htmlUrl: string;
}

export interface PullRequestInfo {
  number: number;
  title: string;
  body: string;
  state: string;
  draft: boolean;
  htmlUrl: string;
  userLogin: string;
  userAvatar: string;
  headRef: string;
  headSha: string;
  baseRef: string;
  createdAt: string;
  updatedAt: string;
  mergeable: boolean | null;
  merged: boolean;
  comments: number;
  commits: number;
  additions: number;
  deletions: number;
  changedFiles: number;
  labels?: string[];
  /** Gitee reviewers (assignees). */
  reviewers?: string[];
  /** Gitee testers. */
  testers?: string[];
  /** GitHub pending review requests. */
  requestedReviewers?: string[];
  milestone?: string;
}

export interface IssueInfo {
  /** GitHub decimal id, or Gitee string ident (e.g. I1A2B3). */
  number: string;
  title: string;
  body: string;
  state: string;
  htmlUrl: string;
  userLogin: string;
  userAvatar: string;
  labels: string[];
  assignees: string[];
  comments: number;
  createdAt: string;
  updatedAt: string;
  isPullRequest: boolean;
  milestone?: string;
  priority?: string;
}

export interface LabelInfo {
  name: string;
  color: string;
  description: string;
}

export interface MilestoneInfo {
  number: number;
  title: string;
  state: string;
  description: string;
  openIssues: number;
  closedIssues: number;
  dueOn: string;
}

export interface IssueComment {
  id: number;
  body: string;
  userLogin: string;
  userAvatar: string;
  createdAt: string;
  htmlUrl: string;
}

export interface CollabRepoMeta {
  fullName: string;
  htmlUrl: string;
  defaultBranch: string;
  private: boolean;
  fork: boolean;
  parentFullName: string;
  parentHtmlUrl: string;
  parentDefaultBranch: string;
}

export interface BranchPushStatus {
  branch: string;
  remote: string;
  localSha: string;
  remoteSha: string;
  existsOnRemote: boolean;
  needsPush: boolean;
}

