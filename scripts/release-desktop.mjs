#!/usr/bin/env node
/**
 * 데스크톱 릴리즈 스크립트
 * 사용법: node scripts/release-desktop.mjs [patch|minor|major|1.2.3]
 *
 * - packages/desktop/package.json 버전만 올림
 * - git commit + tag 생성
 * - origin push → GitHub Actions CI가 빌드/릴리즈
 */
import { readFile, writeFile } from 'node:fs/promises';
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const desktopPkg = path.join(repoDir, 'packages/desktop/package.json');
const siteConfig = path.join(repoDir, 'packages/web/src/shared/config/site.ts');

function run(cmd) {
    return execSync(cmd, { cwd: repoDir, encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'] }).trim();
}

function bumpVersion(current, type) {
    const [major, minor, patch] = current.split('.').map(Number);
    if (type === 'major') return `${major + 1}.0.0`;
    if (type === 'minor') return `${major}.${minor + 1}.0`;
    if (type === 'patch') return `${major}.${minor}.${patch + 1}`;
    // 직접 버전 지정
    if (/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(type)) return type;
    throw new Error(`알 수 없는 버전 타입: ${type}`);
}

const arg = process.argv[2] ?? 'patch';
const raw = await readFile(desktopPkg, 'utf8');
const pkg = JSON.parse(raw);
const oldVersion = pkg.version;
const newVersion = bumpVersion(oldVersion, arg);

if (oldVersion === newVersion) {
    console.error(`버전이 이미 ${oldVersion}입니다.`);
    process.exit(1);
}

// 언스테이지 변경사항 확인
const status = run('git status --porcelain');
if (status) {
    console.error('커밋되지 않은 변경사항이 있습니다. 먼저 커밋해주세요:');
    console.error(status);
    process.exit(1);
}

// 버전 업데이트 — desktop package.json
pkg.version = newVersion;
await writeFile(desktopPkg, `${JSON.stringify(pkg, null, 2)}\n`);
console.log(`✓ desktop 버전: ${oldVersion} → ${newVersion}`);

// 버전 업데이트 — site.ts desktopVersion
const site = await readFile(siteConfig, 'utf8');
const updatedSite = site.replace(
    /desktopVersion:\s*'[^']*'/,
    `desktopVersion: '${newVersion}'`,
);
await writeFile(siteConfig, updatedSite);
console.log(`✓ site.ts desktopVersion: ${oldVersion} → ${newVersion}`);

// 커밋 + 태그
run(`git add packages/desktop/package.json packages/web/src/shared/config/site.ts`);
run(`git commit -m "release(desktop): v${newVersion}"`);
run(`git tag v${newVersion}`);
console.log(`✓ 커밋 + 태그 v${newVersion} 생성`);

// 푸시
run(`git push origin main`);
run(`git push origin v${newVersion}`);
console.log(`✓ origin push 완료 → CI 빌드 시작`);
console.log(`\nhttps://github.com/kscold/slacord/actions 에서 빌드 상태를 확인하세요.`);
