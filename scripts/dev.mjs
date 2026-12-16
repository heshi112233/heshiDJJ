import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const nodeExe = process.execPath;
const viteBin = path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js');

// 直接用当前 Node 可执行文件启动后端与 Vite，不经过 shell，避免警告与中文路径转义问题
const serverProc = spawn(nodeExe, ['server/index.mjs'], {
  cwd: rootDir,
  stdio: 'inherit',
  env: { ...process.env, PORT: '3179' },
});

const clientProc = spawn(nodeExe, [viteBin, '--host', '127.0.0.1', '--port', '5179'], {
  cwd: rootDir,
  stdio: 'inherit',
});

function waitForUrl(url, retries = 50) {
  return new Promise((resolve) => {
    const attempt = (n) => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve(res.statusCode && res.statusCode < 500);
      });
      req.on('error', () => {
        if (n <= 0) return resolve(false);
        setTimeout(() => attempt(n - 1), 300);
      });
    };
    attempt(retries);
  });
}

function openBrowser(url) {
  if (process.platform === 'win32') {
    spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
  } else if (process.platform === 'darwin') {
    spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  }
}

(async () => {
  const [frontendReady, backendReady] = await Promise.all([
    waitForUrl('http://127.0.0.1:5179/'),
    waitForUrl('http://127.0.0.1:3179/api/health'),
  ]);

  if (frontendReady && backendReady) {
    console.log('\n[鹤诗的短视频剪辑工作台] 前后端服务已就绪 -> http://127.0.0.1:5179\n');
    openBrowser('http://127.0.0.1:5179');
  } else if (frontendReady) {
    console.log('\n[鹤诗的短视频剪辑工作台] 前端已就绪 -> http://127.0.0.1:5179\n');
    openBrowser('http://127.0.0.1:5179');
  }
})();

function shutdown() {
  try { serverProc.kill(); } catch {}
  try { clientProc.kill(); } catch {}
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
serverProc.on('exit', (code) => {
  if (code !== null && code !== 0) {
    console.error(`[后端引擎] 异常退出，退出码: ${code}`);
  }
});
clientProc.on('exit', (code) => {
  if (code !== null && code !== 0) {
    console.error(`[前端服务] 异常退出，退出码: ${code}`);
  }
});
