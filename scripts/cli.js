#!/usr/bin/env node
/**
 * 访客通一键脚本：node scripts/cli.js <dev|build|test|db|check>
 * 跨平台（Windows / macOS / Linux），无需额外依赖。
 *
 * 端口环境变量：PORT(API, 默认 3000)、ADMIN_PORT(管理台, 默认 5173)、H5_PORT(H5, 默认 5174)
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const COLORS = { server: '\x1b[36m', admin: '\x1b[35m', h5: '\x1b[32m', test: '\x1b[33m', db: '\x1b[34m', reset: '\x1b[0m' };

function resolvePort(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    console.error(`[cli] 无效端口：${name}=${raw}（应为 1-65535 的整数）`);
    process.exit(1);
  }
  return value;
}
const PORTS = {
  api: resolvePort('PORT', 3000),
  admin: resolvePort('ADMIN_PORT', 5173),
  h5: resolvePort('H5_PORT', 5174),
};
const CHILD_ENV = {
  ...process.env,
  PORT: String(PORTS.api),
  ADMIN_PORT: String(PORTS.admin),
  H5_PORT: String(PORTS.h5),
};

/** 直接调用 Node 安装目录下的 npm-cli.js，避开 Windows 全局前缀 npm.cmd 损坏的问题 */
function resolveNpm() {
  const cli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  if (fs.existsSync(cli)) return { command: process.execPath, prefixArgs: [cli] };
  try {
    const local = require.resolve('npm/bin/npm-cli.js');
    return { command: process.execPath, prefixArgs: [local] };
  } catch {}
  return { command: process.platform === 'win32' ? 'npm.cmd' : 'npm', prefixArgs: [] };
}
const NPM = resolveNpm();
function npmRun(args) { return [NPM.command, [...NPM.prefixArgs, ...args]]; }

function run(command, args, { label = 'cmd', prefix = true, detached = false, shell = process.platform === 'win32', cwd = ROOT, onCreate } = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd,
      shell,
      env: CHILD_ENV,
      stdio: ['inherit', 'pipe', 'pipe'],
      detached,
    });
    if (onCreate) onCreate(child);
    const color = COLORS[label] || '';
    const tag = prefix ? `${color}[${label}]${COLORS.reset} ` : '';
    let bufferOut = '';
    let bufferErr = '';
    const write = (stream, chunk, isErr) => {
      const buf = (isErr ? bufferErr : bufferOut) + chunk.toString();
      const lines = buf.split(/\r?\n/);
      const rest = lines.pop();
      if (isErr) bufferErr = rest; else bufferOut = rest;
      for (const line of lines) (isErr ? process.stderr : process.stdout).write(tag + line + '\n');
    };
    child.stdout.on('data', (c) => write(child.stdout, c, false));
    child.stderr.on('data', (c) => write(child.stderr, c, true));
    child.on('exit', (code, signal) => {
      if (bufferOut) process.stdout.write(tag + bufferOut + '\n');
      if (bufferErr) process.stderr.write(tag + bufferErr + '\n');
      resolve({ code: code === null ? 1 : code, signal, child });
    });
    child.on('error', (e) => {
      console.error(`${tag}启动失败：${e.message}`);
      resolve({ code: 1, child });
    });
  });
}

async function runSequence(items) {
  for (const [label, command, args, cwd] of items) {
    const r = await run(command, args, { label, prefix: false, cwd });
    if (r.code !== 0) {
      console.error(`\n[${label}] 执行失败（退出码 ${r.code}），已中止后续步骤`);
      process.exitCode = r.code;
      return false;
    }
  }
  return true;
}

async function dev() {
  console.log(`启动开发环境：server(${PORTS.api}) + admin(${PORTS.admin}) + h5(${PORTS.h5})，按 Ctrl+C 全部停止\n`);
  const children = [];
  const tasks = [
    ['server', path.join(ROOT, 'packages', 'server'), ['run', 'dev']],
    ['admin', path.join(ROOT, 'packages', 'admin'), ['run', 'dev']],
    ['h5', path.join(ROOT, 'packages', 'h5'), ['run', 'dev']],
  ];
  const stopAll = () => {
    for (const c of children) {
      if (!c || c.exitCode !== null) continue;
      try {
        if (process.platform === 'win32') spawn('taskkill', ['/pid', String(c.pid), '/T', '/F'], { shell: true });
        else process.kill(-c.pid);
      } catch {
        try { c.kill('SIGTERM'); } catch {}
      }
    }
  };
  process.on('SIGINT', () => { stopAll(); process.exit(0); });
  process.on('SIGTERM', () => { stopAll(); process.exit(0); });
  const results = await Promise.all(tasks.map(async ([label, cwd, args]) => {
    const [command, finalArgs] = npmRun(args);
    const useShell = command !== process.execPath && process.platform === 'win32';
    const r = await run(command, finalArgs, { label, prefix: true, detached: true, shell: useShell, cwd, onCreate: (c) => children.push(c) });
    return { label, code: r.code };
  }));
  const failed = results.filter((r) => r.code !== 0);
  if (failed.length) {
    console.error('以下服务异常退出：', failed.map((f) => `${f.label}(${f.code})`).join(', '));
    stopAll();
    process.exitCode = 1;
  }
}

const BUILD = [
  ['server', ...npmRun(['run', 'build']), path.join(ROOT, 'packages', 'server')],
  ['admin', ...npmRun(['run', 'build']), path.join(ROOT, 'packages', 'admin')],
  ['h5', ...npmRun(['run', 'build']), path.join(ROOT, 'packages', 'h5')],
];
const TEST = [
  ['test', process.execPath, ['scripts/smoke.js']],
  ['test', process.execPath, ['scripts/security-test.js']],
  ['test', process.execPath, ['scripts/operations-test.js']],
  ['test', process.execPath, ['scripts/acceptance-test.js']],
  ['test', process.execPath, ['scripts/offline-storage-test.js']],
];
const DB = [
  ['db', ...npmRun(['run', 'db:migrate'])],
  ['db', ...npmRun(['run', 'db:seed'])],
];

const HELP = `访客通一键脚本
用法：npm run <command> 或 node scripts/cli.js <command>

  dev     同时启动 API、管理台、H5，按 Ctrl+C 全部停止
  build   依次构建 server / admin / h5
  test    依次执行 smoke / security / operations / acceptance / offline-storage 回归（前四套需先启动 API）
  db      执行建库建表与种子数据（种子仅全新环境执行一次）
  check   先 build 再 test
  help    显示本帮助

端口环境变量（仅 dev / build / test 等相关进程）：
  PORT        API 端口，默认 3000（同时决定前端 /api 代理目标与测试 BASE 默认值）
  ADMIN_PORT  管理台端口，默认 5173
  H5_PORT     H5 端口，默认 5174
示例：PORT=3100 ADMIN_PORT=5273 H5_PORT=5274 npm run dev
`;

(async () => {
  const cmd = process.argv[2] || 'help';
  if (cmd === 'dev') await dev();
  else if (cmd === 'build') await runSequence(BUILD);
  else if (cmd === 'test') await runSequence(TEST);
  else if (cmd === 'db') await runSequence(DB);
  else if (cmd === 'check') { if (await runSequence(BUILD)) await runSequence(TEST); }
  else console.log(HELP);
})();
