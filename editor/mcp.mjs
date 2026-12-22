// Newline-delimited JSON-RPC for the Marpres editor. Writes protocol messages only to stdout.
import { createInterface } from 'node:readline'
import { callTool, toolDefinitions } from './mcp-tools.mjs'

const versions = ['2025-06-18', '2025-03-26', '2024-11-05']
const instructions = 'Marpres edits the deck open in the local editor at MARPRES_URL (default http://127.0.0.1:3030). Start the editor with npm run dev and leave it running. Read the deck, then change objects by id. The slide is 1280 by 720, y grows downward, and rotate is clockwise degrees for shapes. dx and dy are the top-left. Figures have no height. The open editor asks the person to reload after each saved change.'

function send(message) {
  process.stdout.write(JSON.stringify(message) + '\n')
}

async function handle(message) {
  const { method, params = {} } = message
  if (method === 'initialize') {
    const requested = params.protocolVersion
    return {
      protocolVersion: versions.includes(requested) ? requested : versions[0],
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'marpres', version: '1.0.0' },
      instructions
    }
  }
  if (method === 'ping') return {}
  if (method === 'tools/list') return { tools: toolDefinitions }
  if (method === 'tools/call') {
    const name = params.name
    const args = params.arguments ?? {}
    try {
      const value = await callTool(name, args)
      return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] }
    } catch (error) {
      return { content: [{ type: 'text', text: error.message }], isError: true }
    }
  }
  const error = new Error(`Method not found: ${method}`)
  error.code = -32601
  throw error
}

const lines = createInterface({ input: process.stdin, terminal: false })
lines.on('line', line => {
  const trimmed = line.trim()
  if (!trimmed) return
  let message
  try { message = JSON.parse(trimmed) }
  catch {
    send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
    return
  }
  if (!message || typeof message !== 'object' || message.id === undefined) return
  handle(message).then(
    result => send({ jsonrpc: '2.0', id: message.id, result }),
    error => send({ jsonrpc: '2.0', id: message.id, error: { code: error.code ?? -32603, message: error.message } })
  )
})
