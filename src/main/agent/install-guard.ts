/**
 * Installing software with run_command would skip the approval card that install_tool shows. This is a rule-based
 * check on the command the MODEL wrote (the Tool Hunter's own commands do not pass through here: they run only
 * after the user said yes). It is a seat belt, not a sandbox: a determined obfuscation can get past it, which is
 * why the rest of WO-013 (risk tiers, approval modes) still follows.
 */

const PATTERNS: { re: RegExp; what: string }[] = [
  {
    re: /\b(?:npm|pnpm|yarn|bun)(?:\.cmd)?\s+(?:i|install|add)\b[^\n]*\s(?:-g|--global)\b/i,
    what: 'a global npm install'
  },
  {
    re: /\b(?:npm|pnpm|yarn|bun)(?:\.cmd)?\s+(?:-g|--global)\s+(?:i|install|add)\b/i,
    what: 'a global npm install'
  },
  { re: /\bnpx(?:\.cmd)?\s+(?:-y|--yes)\b/i, what: 'npx that installs a package without asking' },
  {
    re: /\b(?:py(?:thon[\d.]*)?(?:\.exe)?\s+-m\s+)?pip[\d.]*(?:\.exe)?\s+install\b/i,
    what: 'a pip install'
  },
  { re: /\bpipx\s+install\b/i, what: 'a pipx install' },
  { re: /\bwinget(?:\.exe)?\s+(?:install|upgrade|import)\b/i, what: 'a winget install' },
  { re: /\b(?:choco(?:\.exe)?\s+(?:install|upgrade)|cinst)\b/i, what: 'a Chocolatey install' },
  { re: /\bscoop\s+install\b/i, what: 'a Scoop install' },
  {
    re: /\b(?:Install-Module|Install-Script|Install-Package|Install-PSResource|Install-WindowsFeature)\b/i,
    what: 'a PowerShell Gallery or package install'
  },
  {
    re: /\b(?:Add-AppxPackage|Add-WindowsCapability|Enable-WindowsOptionalFeature)\b/i,
    what: 'a system package install'
  },
  { re: /\bmsiexec(?:\.exe)?\b/i, what: 'an MSI install' },
  {
    re: /\b(?:iex|Invoke-Expression)\b[^\n]*\b(?:iwr|irm|Invoke-WebRequest|Invoke-RestMethod|DownloadString)\b/i,
    what: 'downloading and running code'
  },
  {
    re: /\b(?:iwr|irm|Invoke-WebRequest|Invoke-RestMethod|curl(?:\.exe)?|wget)\b[^\n|]*\|\s*(?:iex|Invoke-Expression)\b/i,
    what: 'downloading and running code'
  },
  {
    // the same thing by hand: fetch a program or archive to run it, which skips the approval card
    re: /\b(?:iwr|irm|Invoke-WebRequest|Invoke-RestMethod|curl(?:\.exe)?|wget|Start-BitsTransfer)\b(?:\.exe)?\s[^\n]*\.(?:exe|msi|msix|ps1|bat|cmd|dll|zip|7z|rar)\b/i,
    what: 'downloading a program or archive'
  },
  {
    re: /\bStart-Process\b[^\n]*(?:setup|install)[^\n]*\.(?:exe|msi)\b/i,
    what: 'running an installer'
  },
  {
    re: /\bpip[\d.]*(?:\.exe)?\s+uninstall\b|\bnpm(?:\.cmd)?\s+(?:uninstall|remove|rm)\s+(?:-g|--global)\b|\bwinget(?:\.exe)?\s+uninstall\b/i,
    what: 'an uninstall'
  }
]

export const INSTALL_BLOCKED_HINT =
  'Blocked: installing or removing software with run_command is not allowed, because the user must approve it first. ' +
  'To get a tool use find_tool, then install_tool (it shows the user the evidence and asks). To remove one use uninstall_tool. ' +
  'If that cannot do it, stop and tell the user what you wanted to install and why. Do not try another way around this.'

/** The kind of install the command looks like, or null. A pip install inside a project venv is also caught: use install_tool. */
export function installAttempt(command: string): string | null {
  // look at each line and each ;-separated part, so a harmless first part cannot hide the rest
  for (const piece of command.split(/[\n;]|&&|\|\|/)) {
    const text = piece.trim()
    if (!text) continue
    for (const p of PATTERNS) if (p.re.test(text)) return p.what
  }
  // a pipe into iex spans parts, so check the whole line too
  for (const p of PATTERNS)
    if (p.what === 'downloading and running code' && p.re.test(command)) return p.what
  return null
}
