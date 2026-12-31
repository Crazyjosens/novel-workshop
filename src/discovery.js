import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { isAbsolute, join } from 'node:path'
import { readdir, readFile, writeFile, rename, unlink } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { request } from 'node:https'

// A dedicated channel directory must be created under a trusted user profile.
const check = `
$ErrorActionPreference='Stop'
$p=$env:NW_CHANNEL
$s=[Security.Principal.WindowsIdentity]::GetCurrent().User
if (!(Test-Path -LiteralPath $p)) {
  $a=New-Object Security.AccessControl.DirectorySecurity
  $a.SetAccessRuleProtection($true,$false)
  $a.SetOwner($s)
  $a.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($s,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
  [IO.Directory]::CreateDirectory($p,$a) | Out-Null
}
foreach ($i in @((Get-Item -LiteralPath $p)) + @(Get-ChildItem -LiteralPath $p -Force)) {
  if ($i.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'link' }
  $a=$i.GetAccessControl()
  $r=$a.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])
  if ($a.GetOwner([Security.Principal.SecurityIdentifier]) -ne $s -or $r.Count -ne 1 -or
      $r[0].IdentityReference -ne $s -or $r[0].AccessControlType -ne 'Allow' -or $r[0].PropagationFlags -ne 0 -or
      ($i.PSIsContainer -and (!$a.AreAccessRulesProtected -or $r[0].InheritanceFlags -ne 3))) { throw 'acl' }
}
`
export async function checkChannel(dir) {
  if (process.platform !== 'win32' || !isAbsolute(dir) || !/^[a-z]:[\\/]/i.test(dir)) throw Error('需要 Windows 本地绝对路径')
  await promisify(execFile)(join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', check],
    { windowsHide: true, timeout: 10000, env: { ...process.env, NW_CHANNEL: dir } })
}

export const tls = { minVersion: 'TLSv1.2', maxVersion: 'TLSv1.2', ciphers: 'ECDHE-PSK-CHACHA20-POLY1305' }

export async function publish(dir, workId, port, key) {
  await checkChannel(dir)
  const file = join(dir, randomBytes(16).toString('hex') + '.json')
  const tmp = file + '.tmp'
  try {
    await writeFile(tmp, JSON.stringify({ workId, port, pid: process.pid, key: key.toString('hex') }), { flag: 'wx' })
    await rename(tmp, file)
  } finally { await unlink(tmp).catch(() => {}) }
  return () => unlink(file).catch(() => {})
}

export async function discover(dir, workId) {
  await checkChannel(dir)
  const live = []
  for (const name of await readdir(dir)) {
    if (!/^[a-f0-9]{32}\.json$/.test(name)) continue
    const file = join(dir, name)
    const item = JSON.parse(await readFile(file, 'utf8'))
    if (!Number.isSafeInteger(item.pid) || item.pid <= 0 || !Number.isInteger(item.port) ||
      item.port < 1024 || item.port > 65535 || !/^[a-f0-9]{64}$/.test(item.key)) throw Error('连接记录无效')
    try { process.kill(item.pid, 0) } catch (error) {
      if (error.code !== 'ESRCH') throw error
      await unlink(file).catch(() => {})
      continue
    }
    live.push(item)
  }
  if (live.length !== 1 || !workId || live[0].workId !== workId) return null
  return live[0]
}

// Authenticate the listener before sending any chapter content, even on port reuse.
export function exchange({ port, key }, params, timeout = 60000) {
  return new Promise((resolve, reject) => {
    const req = request({ ...tls, host: '127.0.0.1', port, method: 'POST', agent: false,
      signal: AbortSignal.timeout(timeout), rejectUnauthorized: false,
      pskCallback: () => ({ identity: 'nw', psk: Buffer.from(key, 'hex') }) }, async res => {
      try {
        let body = ''
        for await (const chunk of res.setEncoding('utf8')) body += chunk
        resolve(JSON.parse(body))
      } catch (error) { reject(error) }
    })
    req.on('error', reject)
    req.end(JSON.stringify(params))
  })
}
