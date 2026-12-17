import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { relative } from 'node:path'

const root = new URL('../', import.meta.url)
const proof = new URL('./opening-proof.json', import.meta.url)
function hashFiles(base, files) {
  const hash = createHash('sha256')
  for (const file of files.sort()) {
    const bytes = readFileSync(new URL(file, base))
    hash.update(file + '\0' + bytes.length + '\0').update(bytes).update('\0')
  }
  return hash.digest('hex')
}
function tree(base, folder, include = () => true) {
  return readdirSync(new URL(folder + '/', base), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(fileURLToPath(base), entry.parentPath + '/' + entry.name).replaceAll('\\', '/'))
    .filter(include)
}
export function fingerprint() {
  const files = tree(root, 'src', (name) => /\.(tsx?|css|json)$/.test(name) && !name.endsWith('.test.ts'))
  files.push(...tree(root, '../data', (name) => name.endsWith('.xml')),
    ...tree(root, '../src', (name) => name.endsWith('.as')),
    ...tree(root, 'public'),
    ...tree(root, '../img'), ...tree(root, '../assets/sounds'),
    '../companion_100x77.png', 'audit/openings.json', 'audit/journeys.json',
    'audit/verify_openings.py', 'audit/opening-proof.mjs', 'index.html', 'vite.config.ts',
    'package.json', 'package-lock.json', 'tsconfig.json', 'import-data.mjs', 'import-story.mjs')
  // Git may check out text using CRLF. Hash canonical text while retaining binary bytes.
  const hash = createHash('sha256')
  for (const file of files.sort()) {
    let bytes = readFileSync(new URL(file, root))
    if (/\.(tsx?|css|json|xml|mjs|py|html|as)$/.test(file))
      bytes = Buffer.from(bytes.toString('utf8').replaceAll('\r\n', '\n'))
    hash.update(file + '\0' + bytes.length + '\0').update(bytes).update('\0')
  }
  return hash.digest('hex')
}
export function hasProof() {
  const value = JSON.parse(readFileSync(proof))
  return value.version === 2 && typeof value.buildSha256 === 'string' && value.sha256 === fingerprint()
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // Build inside this entry point, so a stale dist cannot certify current inputs.
  const sha256 = fingerprint()
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
  execFileSync(npm, ['run', 'build'], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' })
  if (fingerprint() !== sha256) throw Error('Inputs changed during build')
  const buildSha256 = hashFiles(root, tree(root, 'dist'))
  execFileSync(process.env.PYTHON || 'python3', ['audit/verify_openings.py'], { cwd: root, stdio: 'inherit' })
  if (fingerprint() !== sha256 || hashFiles(root, tree(root, 'dist')) !== buildSha256)
    throw Error('Inputs or build changed during replay')
  writeFileSync(proof, JSON.stringify({ version: 2, sha256, buildSha256 }, null, 2) + '\n')
}
