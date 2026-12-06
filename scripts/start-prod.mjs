import { spawn, execSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const envPath = path.join(rootDir, '.env');
const envExamplePath = path.join(rootDir, '.env.example');

// 1. 自动初始化并解析 .env（严禁把 NEXT_PUBLIC_* 或 PORT 注入子进程）
if (!fs.existsSync(envPath) && fs.existsSync(envExamplePath)) {
  fs.copyFileSync(envExamplePath, envPath);
  console.log('\x1b[33m%s\x1b[0m', '>>> [配置检测] 未检测到 .env 配置文件，已自动根据 .env.example 生成 .env');
}

if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, 'utf8');
  for (const line of envContent.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const match = trimmed.match(/^([^=]+)=(.*)$/);
    if (match) {
      const key = match[1].trim();
      let val = match[2].trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      // NEXT_PUBLIC_* 仅在前端构建期有效，运行时注入会污染反代/穿透环境；PORT 由下方各内部服务单独指定
      if (key.startsWith('NEXT_PUBLIC_') || key === 'PORT') continue;
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  }
}

function ensurePersistedSecret(key, generateValue, onGenerated) {
  if (process.env[key] && process.env[key].trim() !== '') return;
  const generated = generateValue();
  process.env[key] = generated;
  if (fs.existsSync(envPath)) {
    try {
      let content = fs.readFileSync(envPath, 'utf8');
      const pattern = new RegExp(`^${key}=.*$`, 'm');
      content = pattern.test(content)
        ? content.replace(pattern, `${key}="${generated}"`)
        : `${content}\n${key}="${generated}"\n`;
      fs.writeFileSync(envPath, content, 'utf8');
      onGenerated(generated);
    } catch {
      // 写入失败时仍以内存生成的随机值安全启动
    }
  } else {
    onGenerated(generated);
  }
}

ensurePersistedSecret(
  'JWT_SECRET',
  () => crypto.randomBytes(32).toString('hex'),
  () => {
    console.log('\x1b[32m%s\x1b[0m', '>>> [安全配置] 已自动生成随机 JWT_SECRET 并持久化至 .env');
  }
);

ensurePersistedSecret(
  'ADMIN_PASSWORD',
  () => crypto.randomBytes(9).toString('base64url'),
  (pwd) => {
    console.log(
      '\x1b[33m%s\x1b[0m',
      `🔑 已为管理员账号 admin 生成随机密码 (见 .env 中的 ADMIN_PASSWORD): ${pwd}`
    );
  }
);

// 2. 校验编译产物是否存在
const serverEntry = path.join(rootDir, 'apps/server/dist/index.js');
const standaloneRoot = path.join(rootDir, 'apps/web/.next/standalone');
const standaloneAppDir = path.join(standaloneRoot, 'apps/web');
const standaloneServerJs = path.join(standaloneAppDir, 'server.js');
const webStaticSrc = path.join(rootDir, 'apps/web/.next/static');
const webPublicSrc = path.join(rootDir, 'apps/web/public');

if (!fs.existsSync(serverEntry) || !fs.existsSync(standaloneServerJs)) {
  console.error('\n\x1b[31m❌ 缺少生产构建产物，无法以生产模式启动！\x1b[0m');
  if (!fs.existsSync(serverEntry)) {
    console.error(`  - 未找到后端构建入口: ${serverEntry}`);
  }
  if (!fs.existsSync(standaloneServerJs)) {
    console.error(`  - 未找到前端 standalone 入口: ${standaloneServerJs}`);
  }
  console.error('请先在仓库根目录运行以下命令完成编译：\n  npm run build\n');
  process.exit(1);
}

// 3. 确保 standalone 所需的 .next/static 与 public 已实拷贝到 apps/web/.next/standalone/apps/web
// 注意：严禁使用软链接或 Windows 目录联接（junction），否则后续 next build 递归清理 .next 时会穿透误删源目录！
function removeSymbolicLinkOnly(targetPath) {
  try {
    fs.unlinkSync(targetPath);
  } catch (err) {
    // 兼容部分环境下 Windows 目录联接需通过 rmdirSync 卸载的情况（绝不递归进入目标目录）
    if (process.platform === 'win32' && err && (err.code === 'EPERM' || err.code === 'EISDIR')) {
      fs.rmdirSync(targetPath);
      return;
    }
    throw err;
  }
}

function removePathSafely(targetPath) {
  let stat;
  try {
    stat = fs.lstatSync(targetPath);
  } catch (err) {
    if (err && err.code === 'ENOENT') return;
    throw err;
  }

  if (stat.isSymbolicLink()) {
    removeSymbolicLinkOnly(targetPath);
    return;
  }

  if (stat.isDirectory()) {
    for (const entry of fs.readdirSync(targetPath)) {
      removePathSafely(path.join(targetPath, entry));
    }
    fs.rmdirSync(targetPath);
    return;
  }

  fs.unlinkSync(targetPath);
}

function syncStaticDirectory(sourceDir, targetDir) {
  if (!fs.existsSync(sourceDir)) return;
  fs.mkdirSync(path.dirname(targetDir), { recursive: true });
  // 清理陈旧构建产物或历史遗留软链接，始终以实目录重新拷贝
  removePathSafely(targetDir);
  fs.cpSync(sourceDir, targetDir, { recursive: true, force: true, dereference: true });
}

function syncDirectoryRealCopy(sourceDir, targetDir) {
  let srcDirStat;
  try {
    srcDirStat = fs.statSync(sourceDir);
  } catch (err) {
    if (err && err.code === 'ENOENT') return;
    throw err;
  }
  if (!srcDirStat.isDirectory()) return;

  fs.mkdirSync(path.dirname(targetDir), { recursive: true });

  let targetStat = null;
  try {
    targetStat = fs.lstatSync(targetDir);
  } catch (err) {
    if (!err || err.code !== 'ENOENT') throw err;
  }

  if (targetStat) {
    if (targetStat.isSymbolicLink()) {
      // 仅卸载历史遗留软链接/目录联接本身，绝不穿透影响源目录
      removeSymbolicLinkOnly(targetDir);
      fs.mkdirSync(targetDir, { recursive: true });
    } else if (!targetStat.isDirectory()) {
      fs.unlinkSync(targetDir);
      fs.mkdirSync(targetDir, { recursive: true });
    }
  } else {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  const sourceEntries = fs.readdirSync(sourceDir, { withFileTypes: true });
  const sourceNames = new Set(sourceEntries.map((entry) => entry.name));

  // 删除目标目录中源目录已不存在的陈旧文件、目录或历史软链接
  for (const targetName of fs.readdirSync(targetDir)) {
    if (!sourceNames.has(targetName)) {
      removePathSafely(path.join(targetDir, targetName));
    }
  }

  for (const entry of sourceEntries) {
    const srcPath = path.join(sourceDir, entry.name);
    const destPath = path.join(targetDir, entry.name);
    let srcStat;
    try {
      srcStat = fs.statSync(srcPath);
    } catch (err) {
      if (err && err.code === 'ENOENT') continue;
      throw err;
    }

    if (srcStat.isDirectory()) {
      syncDirectoryRealCopy(srcPath, destPath);
      continue;
    }

    if (!srcStat.isFile()) continue;

    let destStat = null;
    try {
      destStat = fs.lstatSync(destPath);
    } catch (err) {
      if (!err || err.code !== 'ENOENT') throw err;
    }

    if (destStat) {
      if (destStat.isSymbolicLink()) {
        removeSymbolicLinkOnly(destPath);
      } else if (destStat.isDirectory()) {
        removePathSafely(destPath);
      } else if (
        destStat.isFile() &&
        destStat.size === srcStat.size &&
        Math.trunc(destStat.mtimeMs) === Math.trunc(srcStat.mtimeMs)
      ) {
        continue;
      }
    }

    fs.copyFileSync(srcPath, destPath);
    try {
      fs.utimesSync(destPath, srcStat.atimeMs / 1000, srcStat.mtimeMs / 1000);
    } catch {
      // 忽略只读属性或文件系统不支持修改时间戳的情况
    }
  }
}

syncStaticDirectory(webStaticSrc, path.join(standaloneAppDir, '.next/static'));
syncDirectoryRealCopy(webPublicSrc, path.join(standaloneAppDir, 'public'));

const GATEWAY_PORT = parseInt(process.env.GATEWAY_PORT, 10) || 3000;
const WEB_INTERNAL_PORT = 3001;
const SERVER_PORT = 4000;
const HEALTH_URL = `http://127.0.0.1:${SERVER_PORT}/health`;
const WEB_URL = `http://127.0.0.1:${WEB_INTERNAL_PORT}`;

const isWin = process.platform === 'win32';
let serverProc = null;
let webProc = null;
let gatewayServer = null;
let readyTimer = null;
let isShuttingDown = false;

function buildCleanEnv(extra) {
  const env = { ...process.env, ...extra, NODE_ENV: 'production' };
  for (const key of Object.keys(env)) {
    if (key.startsWith('NEXT_PUBLIC_')) {
      delete env[key];
    }
  }
  return env;
}

function isBackendUrl(url) {
  return (
    url === '/health' ||
    url.startsWith('/health?') ||
    url === '/api' ||
    url.startsWith('/api/') ||
    url === '/socket.io' ||
    url.startsWith('/socket.io/') ||
    url.startsWith('/socket.io?')
  );
}

function killProcess(proc) {
  if (!proc || !proc.pid) return;
  try {
    if (isWin) {
      execSync(`taskkill /pid ${proc.pid} /T /F`, { stdio: 'ignore' });
    } else {
      process.kill(proc.pid, 'SIGTERM');
    }
  } catch {
    // 进程可能已退出
  }
}

function cleanup(exitCode = 0) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  if (readyTimer) clearInterval(readyTimer);
  console.log('\n\x1b[33m%s\x1b[0m', '>>> 正在安全停止对战平台生产服务...');
  if (gatewayServer) {
    try {
      gatewayServer.close();
    } catch {}
  }
  killProcess(serverProc);
  killProcess(webProc);
  console.log('\x1b[32m%s\x1b[0m', '>>> 所有服务已安全停止。');
  process.exit(exitCode);
}

process.on('SIGINT', () => cleanup(0));
process.on('SIGTERM', () => cleanup(0));
process.on('exit', () => {
  if (gatewayServer) {
    try {
      gatewayServer.close();
    } catch {}
  }
  killProcess(serverProc);
  killProcess(webProc);
});

function getLocalIps() {
  const interfaces = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        ips.push(iface.address);
      }
    }
  }
  return ips;
}

function checkHttpReady(url) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      res.resume();
      resolve(Boolean(res.statusCode && res.statusCode >= 200 && res.statusCode < 400));
    });
    req.on('error', () => resolve(false));
    req.setTimeout(1000, () => {
      req.destroy();
      resolve(false);
    });
  });
}

function startGateway() {
  gatewayServer = http.createServer((clientReq, clientRes) => {
    const url = clientReq.url || '/';
    const isBackend = isBackendUrl(url);
    const targetPort = isBackend ? SERVER_PORT : WEB_INTERNAL_PORT;
    const rawProto = clientReq.headers['x-forwarded-proto'];
    const forwardedProto =
      typeof rawProto === 'string' && rawProto.trim()
        ? rawProto.split(',')[0].trim()
        : clientReq.socket && clientReq.socket.encrypted
          ? 'https'
          : 'http';

    const proxyReq = http.request(
      {
        hostname: '127.0.0.1',
        port: targetPort,
        path: url,
        method: clientReq.method,
        headers: {
          ...clientReq.headers,
          'x-forwarded-for': clientReq.headers['x-forwarded-for'] || clientReq.socket.remoteAddress || '',
          'x-forwarded-host': clientReq.headers['x-forwarded-host'] || clientReq.headers.host || '',
          'x-forwarded-proto': forwardedProto,
        },
      },
      (proxyRes) => {
        clientRes.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
        proxyRes.on('error', () => {
          if (!clientRes.writableEnded) {
            clientRes.destroy();
          }
        });
        proxyRes.pipe(clientRes);
      }
    );

    const destroyProxyReq = () => {
      if (!proxyReq.destroyed) {
        proxyReq.destroy();
      }
    };
    clientReq.on('aborted', destroyProxyReq);
    clientReq.on('close', () => {
      if (!clientReq.complete && !clientRes.writableEnded) {
        destroyProxyReq();
      }
    });
    clientRes.on('close', () => {
      if (!clientRes.writableEnded) {
        destroyProxyReq();
      }
    });

    proxyReq.on('error', () => {
      if (!clientRes.headersSent) {
        clientRes.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
        clientRes.end(
          JSON.stringify({
            success: false,
            error: '服务网关正在启动或内部服务暂未就绪，请稍后刷新重试',
          })
        );
      } else if (!clientRes.writableEnded) {
        clientRes.destroy();
      }
    });

    clientReq.pipe(proxyReq);
  });

  gatewayServer.on('upgrade', (clientReq, clientSocket, clientHead) => {
    const url = clientReq.url || '/';
    const isBackend = isBackendUrl(url);
    const targetPort = isBackend ? SERVER_PORT : WEB_INTERNAL_PORT;

    let closed = false;
    let proxySocket = null;
    const closeBoth = () => {
      if (closed) return;
      closed = true;
      if (proxySocket && !proxySocket.destroyed) proxySocket.destroy();
      if (!clientSocket.destroyed) clientSocket.destroy();
    };

    clientSocket.on('error', closeBoth);
    clientSocket.on('close', closeBoth);
    clientSocket.on('end', closeBoth);

    proxySocket = net.connect(targetPort, '127.0.0.1', () => {
      if (closed || clientSocket.destroyed) {
        closeBoth();
        return;
      }
      let rawHeaders = `${clientReq.method} ${clientReq.url} HTTP/${clientReq.httpVersion}\r\n`;
      for (let i = 0; i < clientReq.rawHeaders.length; i += 2) {
        rawHeaders += `${clientReq.rawHeaders[i]}: ${clientReq.rawHeaders[i + 1]}\r\n`;
      }
      rawHeaders += '\r\n';

      proxySocket.write(rawHeaders);
      if (clientHead && clientHead.length > 0) {
        proxySocket.write(clientHead);
      }
      clientSocket.pipe(proxySocket);
      proxySocket.pipe(clientSocket);
    });

    proxySocket.on('error', closeBoth);
    proxySocket.on('close', closeBoth);
    proxySocket.on('end', closeBoth);
  });

  gatewayServer.listen(GATEWAY_PORT, '0.0.0.0', () => {
    console.log('\x1b[32m%s\x1b[0m', `>>> [网关就绪] 统一生产网关已监听 0.0.0.0:${GATEWAY_PORT}`);
  });
}

console.log('\x1b[36m%s\x1b[0m', '======================================================================');
console.log('\x1b[36m%s\x1b[0m', '   《战双帕弥什 卡牌对战》 自建部署生产环境启动器 (NODE_ENV=production)');
console.log('\x1b[36m%s\x1b[0m', '======================================================================');

console.log('\x1b[34m%s\x1b[0m', `[1/3] 正在启动编译后的权威后端服务 (内部端口: ${SERVER_PORT})...`);
serverProc = spawn(process.execPath, [serverEntry], {
  cwd: rootDir,
  env: buildCleanEnv({ PORT: String(SERVER_PORT) }),
  stdio: ['inherit', 'pipe', 'pipe'],
});

readline.createInterface({ input: serverProc.stdout }).on('line', (line) => {
  console.log('\x1b[35m[后端]\x1b[0m', line);
});
readline.createInterface({ input: serverProc.stderr }).on('line', (line) => {
  console.error('\x1b[31m[后端错误]\x1b[0m', line);
});
serverProc.on('exit', (code) => {
  if (!isShuttingDown) {
    console.error('\x1b[31m%s\x1b[0m', `❌ 后端进程意外退出 (代码: ${code ?? 'unknown'})`);
    cleanup(code || 1);
  }
});

console.log('\x1b[34m%s\x1b[0m', `[2/3] 正在启动 Next.js Standalone 前端服务 (内部端口: ${WEB_INTERNAL_PORT})...`);
webProc = spawn(process.execPath, [standaloneServerJs], {
  cwd: standaloneRoot,
  env: buildCleanEnv({ PORT: String(WEB_INTERNAL_PORT), HOSTNAME: '127.0.0.1' }),
  stdio: ['inherit', 'pipe', 'pipe'],
});

readline.createInterface({ input: webProc.stdout }).on('line', (line) => {
  console.log('\x1b[36m[前端]\x1b[0m', line);
});
readline.createInterface({ input: webProc.stderr }).on('line', (line) => {
  console.error('\x1b[33m[前端提示]\x1b[0m', line);
});
webProc.on('exit', (code) => {
  if (!isShuttingDown) {
    console.error('\x1b[31m%s\x1b[0m', `❌ 前端进程意外退出 (代码: ${code ?? 'unknown'})`);
    cleanup(code || 1);
  }
});

console.log('\x1b[34m%s\x1b[0m', '[3/3] 正在等待内部服务健康检查通过...');

let attempts = 0;
const maxAttempts = 60;
let serverReady = false;
let webReady = false;

readyTimer = setInterval(async () => {
  attempts++;
  if (!serverReady) {
    serverReady = await checkHttpReady(HEALTH_URL);
    if (serverReady) {
      console.log('\x1b[32m%s\x1b[0m', `>>> [就绪] 权威后端服务正常 (http://127.0.0.1:${SERVER_PORT})`);
    }
  }
  if (!webReady) {
    webReady = await checkHttpReady(WEB_URL);
    if (webReady) {
      console.log('\x1b[32m%s\x1b[0m', `>>> [就绪] Next.js Standalone 前端正常 (http://127.0.0.1:${WEB_INTERNAL_PORT})`);
    }
  }

  if (serverReady && webReady) {
    clearInterval(readyTimer);
    readyTimer = null;
    startGateway();
    const localIps = getLocalIps();
    console.log('\n\x1b[32m%s\x1b[0m', '======================================================================');
    console.log('\x1b[32m%s\x1b[0m', '   ✅ 《战双帕弥什 卡牌对战》生产服务已全部就绪！');
    console.log('\x1b[32m%s\x1b[0m', `   🌐 本机访问地址: http://localhost:${GATEWAY_PORT}`);
    if (localIps.length > 0) {
      console.log(
        '\x1b[32m%s\x1b[0m',
        `   🏠 局域网访问地址: ${localIps.map((ip) => `http://${ip}:${GATEWAY_PORT}`).join('  |  ')}`
      );
    }
    console.log('\x1b[36m%s\x1b[0m', `   🚀 外网穿透只需映射端口 ${GATEWAY_PORT}（无需单独映射 4000 端口）`);
    console.log('\x1b[32m%s\x1b[0m', '======================================================================\n');
  } else if (attempts >= maxAttempts) {
    clearInterval(readyTimer);
    readyTimer = null;
    console.error('\x1b[31m%s\x1b[0m', '❌ 服务启动等待超时，请检查上方后端或前端输出日志。');
    cleanup(1);
  }
}, 1000);
