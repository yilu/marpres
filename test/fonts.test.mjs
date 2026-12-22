import test from 'node:test'
import assert from 'node:assert/strict'
import { parseFontList, listInstalledFonts, fallbackFonts } from '../editor/fonts.mjs'
import { normalizeEditPatch } from '../engine/edit-options.mjs'

test('installed font lists are deduplicated, sorted and limited to names a text box accepts', () => {
  assert.deepEqual(parseFontList('\uFEFFSegoe UI\r\nArial\r\narial\r\n\r\nBahnschrift Light\r\nFont & Co\r\n'), ['Arial', 'Bahnschrift Light', 'Segoe UI'])
  assert.deepEqual(parseFontList('.SF NS\nHelvetica Neue\nGeorgia\n', 'darwin'), ['Georgia', 'Helvetica Neue'])
  assert.deepEqual(parseFontList('DejaVu Sans,DejaVu Sans Condensed\nNoto Serif\nDejaVu Sans\nDejaVu Sans Mono\n', 'linux'), ['DejaVu Sans', 'DejaVu Sans Mono', 'Noto Serif'])
  for (const name of parseFontList('Segoe UI\nCascadia Code\nMS Gothic\nNoto Sans JP\n')) assert.equal(normalizeEditPatch({ font_family: name }, 'box').font_family, name)
})

test('each platform asks its own font service, and failures fall back to common fonts', async () => {
  const calls = []
  const run = output => async (command, args) => { calls.push([command, ...args].join(' ')); return output }
  assert.deepEqual(await listInstalledFonts({ platform: 'win32', run: run({ code: 0, stdout: 'Georgia\r\nArial\r\n' }) }), { fonts: ['Arial', 'Georgia'], source: 'system' })
  assert.match(calls.at(-1), /^powershell\.exe .*InstalledFontCollection/)
  await listInstalledFonts({ platform: 'darwin', run: run({ code: 0, stdout: 'Georgia\n' }) })
  assert.match(calls.at(-1), /^osascript -l JavaScript .*availableFontFamilies/)
  await listInstalledFonts({ platform: 'linux', run: run({ code: 0, stdout: 'Noto Sans\n' }) })
  assert.equal(calls.at(-1), 'fc-list : family')
  assert.deepEqual(await listInstalledFonts({ platform: 'linux', run: run({ code: 127, stdout: '' }) }), { fonts: fallbackFonts, source: 'fallback' })
  assert.deepEqual(await listInstalledFonts({ platform: 'win32', run: run({ code: 0, stdout: '\r\n' }) }), { fonts: fallbackFonts, source: 'fallback' })
})
