const STORAGE_KEY = "auth-er.accounts.v1";
const TOAST_MS = 1800;

const accountListEl = document.getElementById("accountList");
const emptyStateEl = document.getElementById("emptyState");
const globalCountdownEl = document.getElementById("globalCountdown");
const otpauthInputEl = document.getElementById("otpauthInput");
const addLinkBtnEl = document.getElementById("addLinkBtn");
const scanImageBtnEl = document.getElementById("scanImageBtn");
const qrImageInputEl = document.getElementById("qrImageInput");
const importFileInputEl = document.getElementById("importFileInput");
const exportBtnEl = document.getElementById("exportBtn");
const scanCameraBtnEl = document.getElementById("scanCameraBtn");
const scannerModalEl = document.getElementById("scannerModal");
const closeScannerBtnEl = document.getElementById("closeScannerBtn");
const startScannerBtnEl = document.getElementById("startScannerBtn");
const stopScannerBtnEl = document.getElementById("stopScannerBtn");
const cameraPreviewEl = document.getElementById("cameraPreview");
const scanStatusEl = document.getElementById("scanStatus");
const toastEl = document.getElementById("toast");

const algorithmMap = {
  SHA1: "SHA-1",
  SHA256: "SHA-256",
  SHA512: "SHA-512",
};

const keyCache = new Map();
const latestCodeById = new Map();
let accounts = [];
let ticker = null;
let scannerStream = null;
let scannerTimer = null;
let toastTimer = null;

init().catch((error) => {
  console.error("初始化失败", error);
  showToast("初始化失败，请重启应用");
});

async function init() {
  accounts = await loadAccounts();
  bindEvents();
  render();
  startTicker();
}

function bindEvents() {
  addLinkBtnEl.addEventListener("click", handleAddFromLink);
  otpauthInputEl.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      handleAddFromLink();
    }
  });

  scanImageBtnEl.addEventListener("click", () => qrImageInputEl.click());
  qrImageInputEl.addEventListener("change", handleQrImageImport);

  importFileInputEl.addEventListener("change", handleFileImport);
  exportBtnEl.addEventListener("click", handleExport);

  scanCameraBtnEl.addEventListener("click", openScannerModal);
  closeScannerBtnEl.addEventListener("click", closeScannerModal);
  startScannerBtnEl.addEventListener("click", startCameraScan);
  stopScannerBtnEl.addEventListener("click", stopCameraScan);
  scannerModalEl.addEventListener("click", (event) => {
    if (event.target === scannerModalEl) {
      closeScannerModal();
    }
  });

  accountListEl.addEventListener("click", handleAccountAction);
}

async function loadAccounts() {
  if (window.authErDesktop?.readAccounts) {
    try {
      const parsed = await window.authErDesktop.readAccounts();
      if (Array.isArray(parsed)) {
        return parsed.map(normalizeAccount).filter(Boolean);
      }
    } catch (error) {
      console.warn("读取桌面数据失败，将回退 localStorage", error);
    }
  }

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizeAccount).filter(Boolean);
  } catch (error) {
    console.warn("读取本地数据失败", error);
    return [];
  }
}

function saveAccounts() {
  if (window.authErDesktop?.writeAccounts) {
    window.authErDesktop.writeAccounts(accounts).catch((error) => {
      console.warn("写入桌面数据失败", error);
    });
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(accounts));
}

function startTicker() {
  if (ticker) clearInterval(ticker);
  refreshTokens();
  ticker = setInterval(refreshTokens, 1000);
}

async function refreshTokens() {
  if (!accounts.length) {
    globalCountdownEl.textContent = "--s";
    return;
  }

  const now = Date.now();
  const tokens = await Promise.all(
    accounts.map(async (account) => {
      try {
        const code = await generateTotp(account, now);
        return {
          id: account.id,
          code,
          remaining: getRemainingSeconds(account.period, now),
          progress: getRemainingSeconds(account.period, now) / account.period,
        };
      } catch (error) {
        return {
          id: account.id,
          code: "------",
          remaining: 0,
          progress: 0,
          failed: true,
          error,
        };
      }
    })
  );

  const tokenById = new Map(tokens.map((item) => [item.id, item]));
  render(tokenById);

  const remainings = tokens.map((item) => item.remaining).filter((sec) => Number.isFinite(sec));
  const minRemaining = remainings.length ? Math.min(...remainings) : null;
  globalCountdownEl.textContent = minRemaining === null ? "--s" : `${minRemaining}s`;
}

function render(tokenById = new Map()) {
  if (!accounts.length) {
    accountListEl.innerHTML = "";
    emptyStateEl.classList.remove("hidden");
    return;
  }

  emptyStateEl.classList.add("hidden");

  const html = accounts
    .map((account) => {
      const token = tokenById.get(account.id);
      const rawCode = token?.code ?? "------";
      const displayCode = formatCode(rawCode);
      const remaining = token?.remaining ?? account.period;
      const progress = token?.progress ?? 1;
      const isWarn = remaining <= 8;
      const meta = `${account.algorithm}/${account.digits} 位/${account.period}s`;
      const escapedIssuer = escapeHtml(account.issuer);
      const escapedName = escapeHtml(account.name);
      const codeFlash = latestCodeById.get(account.id) && latestCodeById.get(account.id) !== rawCode;
      latestCodeById.set(account.id, rawCode);

      return `
        <article class="token-card" data-id="${escapeHtml(account.id)}">
          <div class="token-head">
            <div>
              <p class="issuer">${escapedIssuer}</p>
              <p class="name">${escapedName}</p>
            </div>
            <button class="icon-btn" data-action="delete" title="删除">Del</button>
          </div>
          <div class="code-row">
            <button class="code-btn ${codeFlash ? "code-flash" : ""}" data-action="copy" data-code="${rawCode}">
              ${displayCode}
            </button>
            <span class="copy-tag">一键复制</span>
          </div>
          <div class="meta">
            <div class="meta-line">
              <span>${escapeHtml(meta)}</span>
              <span>剩余 ${remaining}s</span>
            </div>
            <div class="progress">
              <div class="progress-bar ${isWarn ? "warn" : ""}" style="transform:scaleX(${Math.max(progress, 0)});"></div>
            </div>
          </div>
        </article>
      `;
    })
    .join("");

  accountListEl.innerHTML = html;
}

function handleAccountAction(event) {
  const target = event.target;
  const action = target?.dataset?.action;
  if (!action) return;

  const card = target.closest(".token-card");
  if (!card) return;
  const id = card.dataset.id;
  const account = accounts.find((item) => item.id === id);
  if (!account) return;

  if (action === "delete") {
    accounts = accounts.filter((item) => item.id !== id);
    saveAccounts();
    render();
    showToast("已删除账号");
    return;
  }

  if (action === "copy") {
    const code = target.dataset.code;
    if (!code || code.includes("-")) {
      showToast("当前验证码不可用");
      return;
    }
    copyToClipboard(code)
      .then(() => showToast("验证码已复制"))
      .catch(() => showToast("复制失败，请手动复制"));
  }
}

function handleAddFromLink() {
  const input = otpauthInputEl.value.trim();
  if (!input) {
    showToast("请先粘贴 otpauth 链接");
    return;
  }

  try {
    const account = parseOtpAuthUri(input);
    const added = mergeAccounts([account]);
    if (added > 0) {
      otpauthInputEl.value = "";
      showToast(`已添加 ${added} 个账号`);
    } else {
      showToast("该账号已存在");
    }
  } catch (error) {
    console.warn(error);
    showToast("链接格式不正确或暂不支持");
  }
}

async function handleQrImageImport(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  try {
    const decoded = await decodeQrFromImage(file);
    const added = importFromRawText(decoded);
    if (added > 0) {
      showToast(`二维码导入成功：${added} 个账号`);
    } else {
      showToast("二维码已识别，但账号已存在");
    }
  } catch (error) {
    console.warn(error);
    showToast("未识别到有效二维码内容");
  } finally {
    qrImageInputEl.value = "";
  }
}

async function handleFileImport(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  try {
    const text = await file.text();
    let added = 0;

    if (file.name.toLowerCase().endsWith(".json")) {
      added = importFromJson(text);
    } else {
      added = importFromRawText(text);
    }

    if (added > 0) {
      showToast(`文件导入成功：${added} 个账号`);
    } else {
      showToast("文件可解析，但没有新增账号");
    }
  } catch (error) {
    console.warn(error);
    showToast("导入失败：文件格式不支持");
  } finally {
    importFileInputEl.value = "";
  }
}

async function handleExport() {
  const payload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    app: "Auth-ER",
    accounts: accounts.map((account) => ({
      id: account.id,
      issuer: account.issuer,
      name: account.name,
      secret: account.secret,
      digits: account.digits,
      period: account.period,
      algorithm: account.algorithm,
      otpauth: toOtpAuthUri(account),
    })),
  };

  const fileName = `auth-er-backup-${formatNowForFile()}.json`;

  if (window.authErDesktop?.saveBackup) {
    try {
      const result = await window.authErDesktop.saveBackup(payload, fileName);
      if (result?.canceled) return;
      if (result?.ok) {
        showToast("备份文件已导出");
        return;
      }
      showToast("导出失败");
      return;
    } catch (error) {
      console.warn(error);
      showToast("导出失败");
      return;
    }
  }

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const anchor = document.createElement("a");
  anchor.href = URL.createObjectURL(blob);
  anchor.download = fileName;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 800);
  showToast("备份文件已导出");
}

function importFromJson(text) {
  const parsed = JSON.parse(text);
  let list = [];

  if (Array.isArray(parsed)) {
    list = parsed;
  } else if (Array.isArray(parsed.accounts)) {
    list = parsed.accounts;
  } else {
    throw new Error("Unsupported JSON shape");
  }

  const normalized = list
    .map((item) => {
      if (typeof item?.otpauth === "string") {
        try {
          return parseOtpAuthUri(item.otpauth);
        } catch {
          return null;
        }
      }
      if (!item?.secret) return null;
      return normalizeAccount(item);
    })
    .filter(Boolean);

  return mergeAccounts(normalized);
}

function importFromRawText(text) {
  const links = extractOtpauthLinks(text);
  if (!links.length) {
    throw new Error("No otpauth links found");
  }

  const parsed = links.map(parseOtpAuthUri);
  return mergeAccounts(parsed);
}

function extractOtpauthLinks(text) {
  const content = String(text);
  const matches = content.match(/otpauth:\/\/[^\s"'<>]+/gi) || [];
  return matches.map((value) => value.trim());
}

function mergeAccounts(newAccounts) {
  if (!newAccounts.length) return 0;
  let added = 0;

  for (const account of newAccounts) {
    const exists = accounts.some(
      (item) =>
        item.secret === account.secret &&
        item.name.toLowerCase() === account.name.toLowerCase() &&
        item.issuer.toLowerCase() === account.issuer.toLowerCase()
    );
    if (exists) continue;
    accounts.push(account);
    added += 1;
  }

  if (added > 0) {
    saveAccounts();
    refreshTokens();
  }
  return added;
}

function normalizeAccount(item) {
  if (!item || !item.secret) return null;
  const secret = sanitizeSecret(item.secret);
  if (!secret) return null;

  return {
    id: item.id || generateId(),
    issuer: String(item.issuer || "Unknown").slice(0, 120),
    name: String(item.name || "未命名账号").slice(0, 160),
    secret,
    digits: clampInt(item.digits, 6, 8, 6),
    period: clampInt(item.period, 10, 120, 30),
    algorithm: normalizeAlgorithm(item.algorithm),
  };
}

function parseOtpAuthUri(uri) {
  const url = new URL(uri.trim());
  if (url.protocol !== "otpauth:") {
    throw new Error("Invalid protocol");
  }
  if (url.hostname.toLowerCase() !== "totp") {
    throw new Error("Only totp is supported");
  }

  const labelRaw = decodeURIComponent(url.pathname.replace(/^\//, ""));
  const secret = sanitizeSecret(url.searchParams.get("secret"));
  if (!secret) throw new Error("Missing secret");

  let issuerFromLabel = "";
  let accountName = labelRaw || "未命名账号";
  if (labelRaw.includes(":")) {
    const parts = labelRaw.split(":");
    issuerFromLabel = parts.shift().trim();
    accountName = parts.join(":").trim() || "未命名账号";
  }

  const issuer = (url.searchParams.get("issuer") || issuerFromLabel || "Unknown").trim();
  const digits = clampInt(url.searchParams.get("digits"), 6, 8, 6);
  const period = clampInt(url.searchParams.get("period"), 10, 120, 30);
  const algorithm = normalizeAlgorithm(url.searchParams.get("algorithm") || "SHA1");

  return {
    id: generateId(),
    issuer: issuer.slice(0, 120),
    name: accountName.slice(0, 160),
    secret,
    digits,
    period,
    algorithm,
  };
}

function sanitizeSecret(secret = "") {
  return String(secret).replace(/\s+/g, "").replace(/=+$/g, "").toUpperCase();
}

function normalizeAlgorithm(input = "SHA1") {
  const raw = String(input).toUpperCase().replace("-", "");
  return algorithmMap[raw] ? raw : "SHA1";
}

async function generateTotp(account, now = Date.now()) {
  const secretBytes = decodeBase32(account.secret);
  const algorithm = algorithmMap[account.algorithm] || "SHA-1";
  const period = account.period || 30;
  const counter = Math.floor(now / 1000 / period);

  const key = await getHmacKey(account.id, secretBytes, algorithm);
  const message = counterToBytes(counter);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, message));

  const offset = signature[signature.length - 1] & 0x0f;
  const binary =
    ((signature[offset] & 0x7f) << 24) |
    ((signature[offset + 1] & 0xff) << 16) |
    ((signature[offset + 2] & 0xff) << 8) |
    (signature[offset + 3] & 0xff);

  const digits = account.digits || 6;
  const otp = (binary % 10 ** digits).toString().padStart(digits, "0");
  return otp;
}

function decodeBase32(value) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = sanitizeSecret(value);
  let bits = "";

  for (const char of clean) {
    const index = alphabet.indexOf(char);
    if (index === -1) {
      throw new Error("Invalid base32 secret");
    }
    bits += index.toString(2).padStart(5, "0");
  }

  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  return new Uint8Array(bytes);
}

async function getHmacKey(id, bytes, algorithm) {
  const cacheKey = `${id}:${algorithm}`;
  if (keyCache.has(cacheKey)) return keyCache.get(cacheKey);

  const key = await crypto.subtle.importKey(
    "raw",
    bytes,
    { name: "HMAC", hash: { name: algorithm } },
    false,
    ["sign"]
  );
  keyCache.set(cacheKey, key);
  return key;
}

function counterToBytes(counterNumber) {
  const buffer = new Uint8Array(8);
  let counter = BigInt(counterNumber);
  for (let i = 7; i >= 0; i -= 1) {
    buffer[i] = Number(counter & 0xffn);
    counter >>= 8n;
  }
  return buffer;
}

function getRemainingSeconds(period, now = Date.now()) {
  const elapsed = Math.floor(now / 1000) % period;
  return period - elapsed;
}

function formatCode(code) {
  if (!code || code.includes("-")) return "------";
  if (code.length === 6) return `${code.slice(0, 3)} ${code.slice(3)}`;
  if (code.length === 8) return `${code.slice(0, 4)} ${code.slice(4)}`;
  return code;
}

function toOtpAuthUri(account) {
  const label = encodeURIComponent(`${account.issuer}:${account.name}`);
  const params = new URLSearchParams({
    secret: account.secret,
    issuer: account.issuer,
    period: String(account.period),
    digits: String(account.digits),
    algorithm: account.algorithm,
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

function generateId() {
  return crypto.randomUUID ? crypto.randomUUID() : `id_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

function clampInt(value, min, max, fallback) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function formatNowForFile() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(
    now.getMinutes()
  )}${pad(now.getSeconds())}`;
}

function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

async function copyToClipboard(text) {
  if (navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text);
  }

  const input = document.createElement("input");
  input.value = text;
  document.body.appendChild(input);
  input.select();
  document.execCommand("copy");
  input.remove();
}

function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.remove("hidden");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.add("hidden");
  }, TOAST_MS);
}

function openScannerModal() {
  scannerModalEl.classList.remove("hidden");
  scannerModalEl.setAttribute("aria-hidden", "false");
}

function closeScannerModal() {
  stopCameraScan();
  scannerModalEl.classList.add("hidden");
  scannerModalEl.setAttribute("aria-hidden", "true");
}

async function startCameraScan() {
  if (!navigator.mediaDevices?.getUserMedia) {
    showToast("当前浏览器不支持摄像头");
    return;
  }

  try {
    scannerStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment" },
      audio: false,
    });
    cameraPreviewEl.srcObject = scannerStream;
    scanStatusEl.textContent = "摄像头已启动，正在识别二维码...";

    if (scannerTimer) clearInterval(scannerTimer);
    scannerTimer = setInterval(scanFrame, 350);
  } catch (error) {
    console.warn(error);
    showToast("摄像头启动失败，请检查权限");
  }
}

function stopCameraScan() {
  if (scannerTimer) {
    clearInterval(scannerTimer);
    scannerTimer = null;
  }

  if (scannerStream) {
    scannerStream.getTracks().forEach((track) => track.stop());
    scannerStream = null;
  }
  cameraPreviewEl.srcObject = null;
  scanStatusEl.textContent = "将二维码对准镜头，检测到后会自动添加。";
}

async function scanFrame() {
  if (!cameraPreviewEl.videoWidth || !cameraPreviewEl.videoHeight) return;
  try {
    const result = await decodeQrFromVideo(cameraPreviewEl);
    if (!result) return;
    const added = importFromRawText(result);
    if (added > 0) {
      showToast(`扫码成功：新增 ${added} 个账号`);
    } else {
      showToast("已识别二维码，但账号已存在");
    }
    closeScannerModal();
  } catch {
    // keep scanning
  }
}

async function decodeQrFromImage(file) {
  const bitmap = await createImageBitmap(file);
  try {
    if ("BarcodeDetector" in window) {
      const detector = new BarcodeDetector({ formats: ["qr_code"] });
      const barcodes = await detector.detect(bitmap);
      if (barcodes.length > 0 && barcodes[0].rawValue) {
        return barcodes[0].rawValue;
      }
    }
  } catch {
    // fallback below
  }

  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  if (typeof jsQR === "function") {
    const code = jsQR(imageData.data, imageData.width, imageData.height);
    if (code?.data) return code.data;
  }
  throw new Error("QR not found");
}

async function decodeQrFromVideo(video) {
  if ("BarcodeDetector" in window) {
    try {
      const detector = new BarcodeDetector({ formats: ["qr_code"] });
      const barcodes = await detector.detect(video);
      if (barcodes.length > 0 && barcodes[0].rawValue) {
        return barcodes[0].rawValue;
      }
    } catch {
      // fallback below
    }
  }

  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  if (typeof jsQR === "function") {
    const code = jsQR(imageData.data, imageData.width, imageData.height);
    if (code?.data) return code.data;
  }
  return null;
}
