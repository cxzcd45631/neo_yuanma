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
export function fingerprintFiles() {
  const files = tree(root, 'src', (name) => /\.(tsx?|css|json)$/.test(name) && !name.endsWith('.test.ts'))
  files.push(...tree(root, '../data', (name) => name.endsWith('.xml')),
    ...tree(root, '../src', (name) => name.endsWith('.as')),
    ...tree(root, 'public'),
    ...tree(root, '../img'), ...tree(root, '../assets/sounds'),
    ...tree(root, '../assets/fonts'),
    '../companion_100x77.png', 'audit/openings.json', 'audit/journeys.json',
    'audit/verify_openings.py', 'audit/opening-proof.mjs', 'index.html', 'vite.config.ts',
    'package.json', 'package-lock.json', 'tsconfig.json', 'import-data.mjs', 'import-story.mjs',
    'prepare-fonts.mjs', 'font-compat.mjs', 'src/generated/pixelmid.ttf')
  return files.sort()
}
export function canonicalBytes(file, bytes) {
  return /\.(tsx?|css|json|xml|mjs|py|html|as|webmanifest)$/.test(file)
    ? Buffer.from(bytes.toString('utf8').replaceAll('\r\n', '\n'))
    : bytes
}
export function fingerprint() {
  // Git may check out text using CRLF. Hash canonical text while retaining binary bytes.
  const hash = createHash('sha256')
  for (const file of fingerprintFiles()) {
    const bytes = canonicalBytes(file, readFileSync(new URL(file, root)))
    hash.update(file + '\0' + bytes.length + '\0').update(bytes).update('\0')
  }
  return hash.digest('hex')
}
function buildFingerprint() {
  return hashFiles(root, tree(root, 'dist'))
}
export function hasProof() {
  try {
    const value = JSON.parse(readFileSync(proof))
    return value.version === 2 && value.sha256 === fingerprint() &&
      typeof value.buildSha256 === 'string' && value.buildSha256 === buildFingerprint()
  } catch {
    return false
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // Generate ignored inputs before the first fingerprint, then build in this entry point.
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
  execFileSync(npm, ['run', 'prepare-data'], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' })
  const sha256 = fingerprint()
  execFileSync(npm, ['run', 'build'], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' })
  if (fingerprint() !== sha256) throw Error('Inputs changed during build')
  const buildSha256 = buildFingerprint()
  execFileSync(process.env.PYTHON || 'python3', ['audit/verify_openings.py'], { cwd: root, stdio: 'inherit' })
  if (fingerprint() !== sha256 || buildFingerprint() !== buildSha256)
    throw Error('Inputs or build changed during replay')
  writeFileSync(proof, JSON.stringify({ version: 2, sha256, buildSha256 }, null, 2) + '\n')
}
