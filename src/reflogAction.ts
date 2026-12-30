/** Classify git reflog `%gs` action lines for list badges. */

export type ReflogKind =
  | "commit"
  | "checkout"
  | "reset"
  | "pull"
  | "push"
  | "merge"
  | "rebase"
  | "cherry"
  | "revert"
  | "clone"
  | "branch"
  | "other";

export function classifyReflogAction(action: string): {
  kind: ReflogKind;
  labelKey: string;
  detail: string;
} {
  const raw = (action || "").trim();
  const lower = raw.toLowerCase();
  const detail = raw.includes(":")
    ? raw.slice(raw.indexOf(":") + 1).trim()
    : raw;

  if (/^commit(\s|\(|:|$)/i.test(raw) || lower.startsWith("commit:")) {
    return { kind: "commit", labelKey: "history.reflogKind.commit", detail };
  }
  if (lower.startsWith("checkout:") || lower.includes("moving from")) {
    return { kind: "checkout", labelKey: "history.reflogKind.checkout", detail };
  }
  if (lower.startsWith("reset:")) {
    return { kind: "reset", labelKey: "history.reflogKind.reset", detail };
  }
  if (lower.startsWith("pull:") || lower.startsWith("pull ")) {
    return { kind: "pull", labelKey: "history.reflogKind.pull", detail };
  }
  if (lower.startsWith("push:")) {
    return { kind: "push", labelKey: "history.reflogKind.push", detail };
  }
  if (lower.startsWith("merge") || lower.includes("merge ")) {
    return { kind: "merge", labelKey: "history.reflogKind.merge", detail };
  }
  if (lower.startsWith("rebase") || lower.includes("rebase ")) {
    return { kind: "rebase", labelKey: "history.reflogKind.rebase", detail };
  }
  if (lower.startsWith("cherry-pick") || lower.includes("cherry-pick")) {
    return { kind: "cherry", labelKey: "history.reflogKind.cherry", detail };
  }
  if (lower.startsWith("revert")) {
    return { kind: "revert", labelKey: "history.reflogKind.revert", detail };
  }
  if (lower.startsWith("clone:") || lower.startsWith("clone ")) {
    return { kind: "clone", labelKey: "history.reflogKind.clone", detail };
  }
  if (
    lower.startsWith("branch:") ||
    lower.includes("created from") ||
    lower.startsWith("branching")
  ) {
    return { kind: "branch", labelKey: "history.reflogKind.branch", detail };
  }
  return { kind: "other", labelKey: "history.reflogKind.other", detail: raw };
}
