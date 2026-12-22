import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SourceError } from './source-store.mjs'

const windowsScript = join(dirname(fileURLToPath(import.meta.url)), 'file-dialog.ps1')

function spawnCapture(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true })
    const stdout = []
    const stderr = []
    child.stdout.on('data', chunk => stdout.push(chunk))
    child.stderr.on('data', chunk => stderr.push(chunk))
    child.on('error', error => {
      if (error.code === 'ENOENT') resolve({ code: 127, stdout: '', stderr: error.message })
      else reject(error)
    })
    child.on('close', code => resolve({
      code: code ?? 1,
      stdout: Buffer.concat(stdout).toString('utf8'),
      stderr: Buffer.concat(stderr).toString('utf8')
    }))
  })
}

function chosenPath(value) {
  const path = String(value ?? '').replace(/^\uFEFF/, '').trim()
  return path || null
}

async function windowsDialog({ mode, initialDirectory, defaultName, resultPath }) {
  const { code, stderr } = await spawnCapture('powershell.exe', [
    '-NoProfile', '-STA', '-File', windowsScript,
    '-Mode', mode,
    '-InitialDirectory', initialDirectory ?? '',
    '-DefaultName', defaultName,
    '-ResultPath', resultPath
  ])
  if (code !== 0) throw new SourceError(stderr.trim() || 'The file dialog could not be opened.')
  try { return chosenPath(await readFile(resultPath, 'utf8')) }
  catch (error) { if (error.code === 'ENOENT') return null; throw error }
}

async function macDialog({ mode, initialDirectory, defaultName }) {
  const prompt = mode === 'save' ? 'New deck' : 'Open deck'
  const directory = initialDirectory || '.'
  const script = mode === 'save'
    ? `POSIX path of (choose file name with prompt ${JSON.stringify(prompt)} default name ${JSON.stringify(defaultName)} default location POSIX file ${JSON.stringify(directory)})`
    : `POSIX path of (choose file with prompt ${JSON.stringify(prompt)} default location POSIX file ${JSON.stringify(directory)})`
  const { code, stdout, stderr } = await spawnCapture('osascript', ['-e', script])
  if (code !== 0) {
    if (/cancel/i.test(stderr) || code === 1) return null
    throw new SourceError(stderr.trim() || 'The file dialog could not be opened.')
  }
  return chosenPath(stdout)
}

async function linuxDialog({ mode, initialDirectory, defaultName }) {
  const filename = mode === 'save' ? join(initialDirectory || '.', defaultName) : (initialDirectory ? `${initialDirectory}/` : '')
  const args = ['--file-selection', `--title=${mode === 'save' ? 'New deck' : 'Open deck'}`, `--filename=${filename}`]
  if (mode === 'save') args.push('--save', '--confirm-overwrite')
  else args.push('--file-filter=Markdown | *.md *.markdown')
  const { code, stdout, stderr } = await spawnCapture('zenity', args)
  if (code === 127) throw new SourceError('The file dialog could not be opened.')
  if (code !== 0) return null
  return chosenPath(stdout)
}

export async function pickMarkdownFile({ mode, initialDirectory, defaultName = 'untitled.md', run } = {}) {
  if (mode !== 'open' && mode !== 'save') throw new SourceError('Choose open or save.')
  if (run) return chosenPath(await run({ mode, initialDirectory, defaultName }))
  if (process.platform === 'win32') {
    const directory = await mkdtemp(join(tmpdir(), 'marpres-dialog-'))
    try {
      return await windowsDialog({ mode, initialDirectory, defaultName, resultPath: join(directory, 'choice.txt') })
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  }
  if (process.platform === 'darwin') return macDialog({ mode, initialDirectory, defaultName })
  return linuxDialog({ mode, initialDirectory, defaultName })
}
