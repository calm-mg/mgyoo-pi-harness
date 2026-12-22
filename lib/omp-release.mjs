import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const ompName = process.platform === 'win32' ? 'omp.exe' : 'omp';
// The image copies only this module, so the OMP pin lives beside its hashes.
export const OMP_VERSION = '19.8.9';

// Official release manifest: https://build.stencil.so/api/products/omp/versions/19.8.9/macos-arm64
// Pin bytes as well as the version. An unknown PATH wrapper is never executed to identify it.
const ompBuilds = {
  '19.8.9': {
    'macos-arm64': '7b297508471e12078e72c4abd7acf020f106075f8f2d3b28504a3d95a6211678',
    'macos-x86_64': '1fb6a65f6988077e77ad6d1d5a7f8c305cfca765182427ab4423ae82d5f6cf32',
    'linux-arm64': '40f99ec25878ccbec94a0239f936a0150e2c608f3f57f81775a6554304769748',
    'linux-x86_64': '9e7bc1217986edbf40c013fa89b41bced3b8befd427bace736d0aa74415108e9',
    'linux-musl-arm64': '5f932e1f86bcdc42945a37419fe5ad691d510bce813e909c6ff252a9145f63bc',
    'linux-musl-x86_64': 'fdec2830049043309c3d3a9ae7942f7e5bb404945834390c7bfc0ff5b4463703',
    'windows-arm64': 'ed57e40cd1192988d8a6b295d3929b23d5e6ad14485dd1a7a68329853f473db9',
    'windows-x86_64': 'e08192da61edf1681d4b552c3300dddd4b4681db5bf659376de1f8d5ab7b58a9',
  },
};

export function ompTarget() {
  let os = { win32: 'windows', darwin: 'macos', linux: 'linux' }[process.platform];
  if (os === 'linux' && !process.report.getReport().header.glibcVersionRuntime) os = 'linux-musl';
  const target = `${os}-${process.arch === 'x64' ? 'x86_64' : process.arch}`;
  const hash = ompBuilds[OMP_VERSION]?.[target];
  if (!hash) throw new Error(`지원하는 OMP 바이너리가 없습니다: ${process.platform}/${process.arch}, ${OMP_VERSION}`);
  return { target, hash };
}

export async function installOmp(root) {
  const { target, hash } = ompTarget();
  const version = OMP_VERSION;
  const endpoint = `https://build.stencil.so/api/products/omp/versions/${version}/${target}`;
  try {
    const response = await fetch(endpoint, { signal: AbortSignal.timeout(60_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const release = await response.json();
    if (release.build?.version !== version || release.file?.sha256 !== hash || !release.download?.startsWith('https://')) {
      throw new Error('공식 릴리스 정보가 고정 버전/해시와 일치하지 않습니다');
    }
    const download = await fetch(release.download, { signal: AbortSignal.timeout(900_000) });
    if (!download.ok || !download.body) throw new Error(`HTTP ${download.status}`);
    const digest = createHash('sha256');
    const checksum = new Transform({ transform(chunk, encoding, done) { digest.update(chunk); done(null, chunk); } });
    await pipeline(download.body, checksum, createWriteStream(join(root, ompName), { flags: 'wx', mode: 0o755 }));
    if (digest.digest('hex') !== hash) throw new Error('SHA-256 불일치');
  } catch (err) { throw new Error(`OMP 다운로드 실패 (${endpoint}): ${err.message}`); }
}
