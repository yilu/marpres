import { spawn } from 'node:child_process'

// Shown when the system font list cannot be read. Each is common on Windows and macOS.
export const fallbackFonts = ['Arial', 'Calibri', 'Cambria', 'Consolas', 'Courier New', 'Georgia', 'Helvetica', 'Segoe UI', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana']

// The same characters normalizeEditPatch accepts in a font family name.
const usableName = /^[\p{L}\p{N} _-]+$/u

const commands = {
  win32: ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Add-Type -AssemblyName System.Drawing; (New-Object System.Drawing.Text.InstalledFontCollection).Families | ForEach-Object { $_.Name }']],
  darwin: ['osascript', ['-l', 'JavaScript', '-e', "ObjC.import('AppKit'); ObjC.deepUnwrap($.NSFontManager.sharedFontManager.availableFontFamilies).join('\\n')"]],
  linux: ['fc-list', [':', 'family']]
}

function capture(command, args, timeout = 15000) {
  return new Promise(resolve => {
    let child
    try { child = spawn(command, args, { windowsHide: true }) } catch { return resolve({ code: 127, stdout: '' }) }
    const stdout = []
    const timer = setTimeout(() => child.kill(), timeout)
    child.stdout.on('data', chunk => stdout.push(chunk))
    child.on('error', () => { clearTimeout(timer); resolve({ code: 127, stdout: '' }) })
    child.on('close', code => { clearTimeout(timer); resolve({ code: code ?? 1, stdout: Buffer.concat(stdout).toString('utf8') }) })
  })
}

// fc-list prints localized alternatives as "Name,Other Name"; the first is the family.
export function parseFontList(text, platform = process.platform) {
  const names = new Map()
  for (const line of String(text ?? '').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const name = (platform === 'linux' ? line.split(',')[0] : line).replace(/\\-/g, '-').trim()
    if (!name || name.startsWith('.') || !usableName.test(name)) continue
    if (!names.has(name.toLowerCase())) names.set(name.toLowerCase(), name)
  }
  return [...names.values()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
}

let cached
export function listInstalledFonts({ platform = process.platform, run = capture } = {}) {
  if (cached && run === capture && platform === process.platform) return cached
  const result = (async () => {
    const command = commands[platform] ?? commands.linux
    const { code, stdout } = await run(...command)
    const fonts = code === 0 ? parseFontList(stdout, platform) : []
    return fonts.length ? { fonts, source: 'system' } : { fonts: [...fallbackFonts], source: 'fallback' }
  })()
  if (run === capture && platform === process.platform) cached = result
  return result
}
