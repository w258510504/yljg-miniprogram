#!/usr/bin/env node
/**
 * 银龄守望者小程序 · 唯一上传入口（2026-12-21 统一版本号）
 *
 * 规则：全项目统一一条版本线 2.1.x，根目录 VERSION 是版本号唯一源。
 * 以后所有会话 / 所有人上传小程序，一律走这个脚本，不要再手写 cli.bat upload -v：
 *   node upload-version.js -m "本次改动说明"           # 修订号自动 +1（2.1.0 → 2.1.1）并上传
 *   node upload-version.js -m "说明" --no-bump         # 不改号，按 VERSION 原样上传
 * 脚本会：改 VERSION → 同步预约页水印 v2.1.x → 调开发者工具 CLI 上传 → 提交并推送版本文件。
 *
 * 可选参数：
 *   -m, --message <说明>   本次上传说明（必填，会写进开发者工具“开发版本”备注）
 *   --no-bump              不自动 +1
 *   --dry                  只演练，不真正上传、不改文件
 *   --no-push              只本地提交，不 git push
 *   --cli <path>           指定 cli.bat（默认 D:\小程序开发\微信web开发者工具_新版\cli.bat）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execSync, execFileSync } = require('child_process');

const ROOT = __dirname;
const VERSION_FILE = path.join(ROOT, 'VERSION');
const WATERMARK_FILE = path.join(ROOT, 'pages', 'appointment', 'appointment.wxml');
const DEFAULT_CLI = 'D:\\小程序开发\\微信web开发者工具_新版\\cli.bat';
const WATERMARK_RE = /(<text class="ver-tag">v)(\d+\.\d+\.\d+)(<\/text>)/;

// ---------- 参数 ----------
const argv = process.argv.slice(2);
const opts = { bump: true, dry: false, push: true, desc: '', cli: DEFAULT_CLI };
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '-m' || a === '--message') { opts.desc = argv[++i] || ''; }
  else if (a === '--no-bump') { opts.bump = false; }
  else if (a === '--dry') { opts.dry = true; }
  else if (a === '--no-push') { opts.push = false; }
  else if (a === '--cli') { opts.cli = argv[++i] || DEFAULT_CLI; }
  else if (a === '-h' || a === '--help') { console.log(fs.readFileSync(__filename, 'utf8').split('*/')[0]); process.exit(0); }
  else { console.error('未知参数: ' + a); process.exit(2); }
}
if (!opts.desc) { console.error('缺少 -m "本次改动说明"'); process.exit(2); }
// 说明里的引号/控制符会打断 cmd 命令行，直接清掉
const desc = String(opts.desc).replace(/["\r\n&|<>^]/g, ' ').trim();

// ---------- 版本号 ----------
function readVersion() {
  if (!fs.existsSync(VERSION_FILE)) { console.error('缺少 VERSION 文件'); process.exit(1); }
  const v = fs.readFileSync(VERSION_FILE, 'utf8').trim();
  if (!/^\d+\.\d+\.\d+$/.test(v)) { console.error('VERSION 格式不对（应为 x.y.z）: ' + v); process.exit(1); }
  return v;
}
function bumpPatch(v) {
  const [maj, min, pat] = v.split('.').map(n => parseInt(n, 10));
  return `${maj}.${min}.${pat + 1}`;
}
function syncWatermark(ver) {
  if (!fs.existsSync(WATERMARK_FILE)) return false;
  const s = fs.readFileSync(WATERMARK_FILE, 'utf8');
  if (!WATERMARK_RE.test(s)) return false;
  fs.writeFileSync(WATERMARK_FILE, s.replace(WATERMARK_RE, `$1${ver}$3`));
  return true;
}

const oldVer = readVersion();
const ver = opts.bump ? bumpPatch(oldVer) : oldVer;
console.log(`[版本] ${oldVer} → ${ver}${opts.bump ? '（修订号 +1）' : '（保持不变）'}`);

if (opts.dry) {
  console.log(`[演练] 将同步水印 v${ver}，并以 -v ${ver} -d "${desc}" 调 ${opts.cli} upload`);
  process.exit(0);
}

// 写入新版本号 + 水印（上传失败则回滚）
const wxmlBackup = fs.existsSync(WATERMARK_FILE) ? fs.readFileSync(WATERMARK_FILE) : null;
fs.writeFileSync(VERSION_FILE, ver + '\n');
const wmOk = syncWatermark(ver);
console.log(`[版本] VERSION 已写入 ${ver}${wmOk ? '，预约页水印已同步 v' + ver : '（未找到水印节点，跳过）'}`);

// ---------- 上传 ----------
if (!fs.existsSync(opts.cli)) {
  fs.writeFileSync(VERSION_FILE, oldVer + '\n');
  if (wxmlBackup) fs.writeFileSync(WATERMARK_FILE, wxmlBackup);
  console.error(`[上传] 找不到开发者工具 CLI: ${opts.cli}（可用 --cli 指定）`);
  process.exit(1);
}
console.log(`[上传] 调开发者工具 CLI 上传 v${ver} ...`);
const cmd = `"${opts.cli}" upload --project "${ROOT}" -v ${ver} -d "${desc}"`;
// 坑（2026-12-22）：CLI 上传失败时退出码仍是 0（如 IDE 占用 23993 致 backend exitCode=5），
// 只看 execSync 是否抛错会误报"成功"。必须捕获输出，出现失败标记一律判失败。
let uploadOk = false;
let cliOut = '';
try {
  cliOut = String(execSync(cmd, { encoding: 'utf8', cwd: path.dirname(opts.cli), timeout: 300000 }) || '');
  uploadOk = true;
} catch (e) {
  uploadOk = false;
  cliOut = String((e && e.stdout) || '') + String((e && e.stderr) || '');
}
if (cliOut) process.stdout.write(cliOut);
if (/×\s*Upload|\[error\]|backend stopped before ready/i.test(cliOut)) uploadOk = false;
if (!uploadOk) {
  // 上传失败：版本号回滚，避免版本空跳
  fs.writeFileSync(VERSION_FILE, oldVer + '\n');
  if (wxmlBackup) fs.writeFileSync(WATERMARK_FILE, wxmlBackup);
  console.error(`[上传] 失败，版本号已回滚为 ${oldVer}（检查开发者工具是否已登录、基础库是否正确）`);
  process.exit(1);
}
console.log(`[上传] 成功：v${ver}`);

// ---------- 提交并推送版本文件 ----------
try {
  // 注意：Git Bash 的 ssh 需要正斜杠路径，Windows 反斜杠会被吃成 "C:Userspc..." 导致 push 失败
  const homeDir = (process.env.HOME || process.env.USERPROFILE || '').replace(/\\/g, '/');
  const gitKey = homeDir + '/.ssh/id_ed25519_github';
  const git = (args) => execFileSync('git', args, {
    cwd: ROOT, stdio: 'inherit',
    env: Object.assign({}, process.env, {
      GIT_SSH_COMMAND: `ssh -i "${gitKey}" -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15`
    })
  });
  // 2026-12-21 修复：原来只提交 VERSION + 水印，业务代码改动会漏提交（本地已上传、GitHub 却没有）
  // 统一先暂存所有已跟踪文件的改动，并纳入 pkg-ai 新增原子接口文件（排除 .bak 备份）
  git(['add', '-u']);
  git(['add', '-A', '--', 'pkg-ai']);
  git(['commit', '-m', `chore(release): v${ver} — ${desc}`]);
  if (opts.push) git(['push', 'origin', 'master']);
  console.log(`[git] 已提交${opts.push ? '并推送' : ''} v${ver}（VERSION + 预约页水印 + 本次全部已跟踪改动）`);
} catch (e) {
  console.warn('[git] 版本文件提交/推送失败（不影响已上传的版本，请手动处理）:', e.message);
}
