/**
 * Resolve GitHub token from 青枝 local login (same data dir as the desktop app).
 * Order: auth.json → Windows Credential Manager (keyring) → git credential → env.
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

function qingzhiDataDir() {
  if (process.platform === "win32") {
    const local = process.env.LOCALAPPDATA;
    if (!local) throw new Error("找不到 LOCALAPPDATA");
    return path.join(local, "qingzhi");
  }
  const xdg = process.env.XDG_DATA_HOME;
  if (xdg) return path.join(xdg, "qingzhi");
  const home = process.env.HOME || "";
  return path.join(home, ".local", "share", "qingzhi");
}

function readWinCredPassword(target) {
  if (process.platform !== "win32") return "";
  const ps = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public class QingzhiCredRead {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct CREDENTIAL {
    public uint Flags; public uint Type; public IntPtr TargetName; public IntPtr Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
    public uint CredentialBlobSize; public IntPtr CredentialBlob;
    public uint Persist; public uint AttributeCount; public IntPtr Attributes;
    public IntPtr TargetAlias; public IntPtr UserName;
  }
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool CredRead(string target, uint type, uint reservedFlag, out IntPtr credPtr);
  [DllImport("advapi32.dll", SetLastError = true)]
  public static extern void CredFree(IntPtr cred);
  public static string Read(string target) {
    IntPtr p;
    if (!CredRead(target, 1, 0, out p)) return "";
    try {
      var c = Marshal.PtrToStructure<CREDENTIAL>(p);
      if (c.CredentialBlob == IntPtr.Zero || c.CredentialBlobSize == 0) return "";
      return Marshal.PtrToStringUni(c.CredentialBlob, (int)c.CredentialBlobSize / 2) ?? "";
    } finally { CredFree(p); }
  }
}
"@
[QingzhiCredRead]::Read(${JSON.stringify(target)})
`.trim();
  try {
    const r = spawnSync(
      "powershell",
      ["-NoProfile", "-NonInteractive", "-Command", ps],
      { encoding: "utf8", windowsHide: true, timeout: 8000 },
    );
    if (r.status !== 0) return "";
    return String(r.stdout || "").trim();
  } catch {
    return "";
  }
}

function readGitCredentialGithub() {
  try {
    const r = spawnSync(
      "git",
      ["credential", "fill"],
      {
        input: "protocol=https\nhost=github.com\n\n",
        encoding: "utf8",
        windowsHide: true,
        timeout: 5000,
      },
    );
    if (r.status !== 0) return { login: "", token: "" };
    const text = String(r.stdout || "");
    let login = "";
    let token = "";
    for (const line of text.split(/\r?\n/)) {
      if (line.startsWith("username=")) login = line.slice(9).trim();
      if (line.startsWith("password=")) token = line.slice(9).trim();
    }
    return { login, token };
  } catch {
    return { login: "", token: "" };
  }
}

/**
 * @returns {{
 *   ok: boolean,
 *   login: string,
 *   source: string,
 *   token: string,
 *   dataDir: string,
 *   message: string,
 * }}
 */
export function resolveGithubAuth() {
  const dataDir = qingzhiDataDir();
  const authPath = path.join(dataDir, "auth.json");

  const envToken = (
    process.env.GITHUB_TOKEN ||
    process.env.GH_TOKEN ||
    ""
  ).trim();

  /** @type {any} */
  let store = null;
  if (fs.existsSync(authPath)) {
    try {
      store = JSON.parse(fs.readFileSync(authPath, "utf8"));
    } catch (e) {
      return {
        ok: false,
        login: "",
        source: "",
        token: "",
        dataDir,
        message: `读取 auth.json 失败：${e.message || e}`,
      };
    }
  }

  const gh = store?.github || {};
  const accounts = Array.isArray(gh.accounts) ? gh.accounts : [];
  const active =
    accounts.find((a) => a.id && a.id === gh.activeId) || accounts[0] || null;
  const login = String(active?.login || gh.login || "").trim();
  let token = String(active?.token || gh.token || "").trim();
  let source = token ? "auth.json" : "";

  if (!token && active?.id) {
    const key = `github:${active.id}:token`;
    const targets = [
      `com.qingzhi.app/${key}`,
      key,
      `com.qingzhi.app:github:${active.id}:token`,
    ];
    for (const t of targets) {
      const got = readWinCredPassword(t);
      if (got) {
        token = got;
        source = "系统凭据";
        break;
      }
    }
  }

  if (!token) {
    const git = readGitCredentialGithub();
    if (git.token) {
      token = git.token;
      source = "git credential";
      return {
        ok: true,
        login: git.login || login || "git",
        source,
        token,
        dataDir,
        message: `已从 Git 凭据读取（${git.login || "github.com"}）`,
      };
    }
  }

  if (!token && envToken) {
    return {
      ok: true,
      login: login || "env",
      source: "环境变量",
      token: envToken,
      dataDir,
      message: "已使用 GITHUB_TOKEN / GH_TOKEN",
    };
  }

  if (!token) {
    return {
      ok: false,
      login,
      source: "",
      token: "",
      dataDir,
      message: fs.existsSync(authPath)
        ? login
          ? `已找到账号 ${login}，但本地没有可用 Token。请先在青枝「设置 → 账号」登录 GitHub，或设置环境变量 GITHUB_TOKEN。`
          : "本地有 auth.json，但没有 GitHub 账号。请先在青枝里登录 GitHub。"
        : "未找到青枝登录数据。请先打开青枝并在「设置 → 账号」登录 GitHub。",
    };
  }

  return {
    ok: true,
    login: login || "github",
    source,
    token,
    dataDir,
    message: `已登录 GitHub：${login || "（未知用户）"}（来源：${source}）`,
  };
}

export function authStatusPublic() {
  const a = resolveGithubAuth();
  return {
    ok: a.ok,
    login: a.login,
    source: a.source,
    dataDir: a.dataDir,
    message: a.message,
    // never expose token to the browser
  };
}
