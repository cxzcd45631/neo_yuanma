import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

// Never infer a successful browser run merely from the existence of a route.
const root = new URL('../', import.meta.url)
const proof = new URL('./opening-proof.json', import.meta.url)
function fingerprint() {
  const hash = createHash('sha256')
  const files = readdirSync(new URL('src/', root), { recursive: true })
    .filter((name) => /\.(tsx?|css|json)$/.test(name) && !name.endsWith('.test.ts'))
    .map((name) => 'src/' + name.replaceAll('\\', '/'))
  files.push(
    'audit/openings.json',
    'audit/journeys.json',
    'audit/verify_openings.py',
    'index.html',
    'vite.config.ts',
    'package-lock.json',
  )
  for (const file of files.sort())
    hash.update(file + '\0' + readFileSync(new URL(file, root), 'utf8').replaceAll('\r\n', '\n') + '\0')
  return hash.digest('hex')
}
export function hasProof() {
  return JSON.parse(readFileSync(proof)).sha256 === fingerprint()
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const sha256 = fingerprint()
  execFileSync(process.env.PYTHON || 'python3', ['audit/verify_openings.py'], { cwd: root, stdio: 'inherit' })
  if (fingerprint() !== sha256) throw Error('Inputs changed during replay')
  writeFileSync(proof, JSON.stringify({ sha256 }, null, 2) + '\n')
}
