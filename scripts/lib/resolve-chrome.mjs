import fs from 'node:fs';
import path from 'node:path';

/**
 * 解析本地可用的 Chrome / Chromium / Edge 浏览器路径，
 * 优先读取 CHROME_PATH 环境变量，其次探测当前系统的常见安装位置。
 */
export function resolveChromePath() {
  const explicit = (process.env.CHROME_PATH || '').trim();
  if (explicit) {
    if (fs.existsSync(explicit)) return explicit;
    throw new Error(`CHROME_PATH 指定的浏览器路径不存在: ${explicit}`);
  }

  const candidates = [];
  if (process.platform === 'win32') {
    const programFiles = process.env.PROGRAMFILES || path.join(process.env.SystemDrive || 'C:', 'Program Files');
    const programFilesX86 =
      process.env['PROGRAMFILES(X86)'] || path.join(process.env.SystemDrive || 'C:', 'Program Files (x86)');
    const localAppData = process.env.LOCALAPPDATA;
    for (const base of [programFiles, programFilesX86, localAppData].filter(Boolean)) {
      candidates.push(
        path.join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'),
        path.join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe')
      );
    }
  } else if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium'
    );
  } else {
    candidates.push(
      '/usr/bin/google-chrome',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/usr/bin/microsoft-edge'
    );
  }

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error('未找到可用的 Chrome / Edge 浏览器，请通过 CHROME_PATH 环境变量指定可执行文件路径');
}
