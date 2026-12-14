import { invoke } from "@tauri-apps/api/core";

// 本地 OCR：tesseract.js + 本地 eng 数据（public/ocr，由 scripts/copy-ocr-assets.mjs 复制）。
// 只识别发票「价税合计（小写）」区域的数字；PDF 先用 pdf.js 渲染首页，再走同一套裁剪识别。

// 图片发票（826x551 电子发票）的「￥金额」相对位置
export const INVOICE_ROI = { x: 0.735, y: 0.692, width: 0.12, height: 0.04 };
// PDF 发票整页渲染后的「￥金额」相对位置（页面按宽度渲染到约 1800px）
export const PDF_INVOICE_ROI = { x: 0.735, y: 0.692, width: 0.12, height: 0.04 };

declare global {
  interface Window {
    Tesseract?: any;
  }
}

let scriptPromise: Promise<void> | null = null;

function loadTesseract(): Promise<void> {
  if (window.Tesseract) return Promise.resolve();
  if (!scriptPromise) {
    scriptPromise = new Promise<void>((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "/ocr/tesseract.min.js";
      s.onload = () => resolve();
      s.onerror = () => reject(new Error("OCR 引擎加载失败（缺少 /ocr/tesseract.min.js）"));
      document.head.appendChild(s);
    });
  }
  return scriptPromise;
}

let workerPromise: Promise<any> | null = null;

async function getWorker(onProgress?: (progress: number) => void): Promise<any> {
  if (!workerPromise) {
    workerPromise = (async () => {
      await loadTesseract();
      const worker = await window.Tesseract.createWorker("eng", 1, {
        workerPath: "/ocr/worker.min.js",
        corePath: "/ocr/core/tesseract-core-simd-lstm.wasm.js",
        langPath: "/ocr/lang",
        gzip: true,
        cacheMethod: "none",
        workerBlobURL: false,
        logger: (m: any) => {
          if (m?.status === "recognizing text" && typeof m.progress === "number") {
            onProgress?.(m.progress);
          }
        },
      });
      await worker.setParameters({
        tessedit_char_whitelist: "0123456789.,",
        tessedit_pageseg_mode: "7",
      });
      return worker;
    })();
    workerPromise.catch(() => { workerPromise = null; });
  }
  return workerPromise;
}

/** 把本地图片文件读成 dataURL（供软件内预览/识别） */
export async function readImageDataUrl(path: string): Promise<string> {
  const b64 = await invoke<string>("read_file_base64", { path });
  const ext = path.split(".").pop()?.toLowerCase() || "jpg";
  const mimes: Record<string, string> = {
    png: "image/png",
    webp: "image/webp",
    gif: "image/gif",
    bmp: "image/bmp",
  };
  const mime = mimes[ext] || "image/jpeg";
  return `data:${mime};base64,${b64}`;
}

/** 是否可在软件内直接预览的图片格式 */
export function isPreviewableImage(path: string): boolean {
  return /\.(jpe?g|png|webp|gif|bmp)$/i.test(path);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("图片加载失败"));
    img.src = src;
  });
}

export interface CropResult {
  canvas: HTMLCanvasElement;
  dataUrl: string;
}

export interface InvoicePage {
  isPdf: boolean;
  /** 整页画布（图片发票=原尺寸；PDF=渲染后的首页） */
  canvas: HTMLCanvasElement;
  /** 供弹窗左侧显示的整页图 */
  pageUrl: string;
}

let pdfLibPromise: Promise<any> | null = null;

/** pdf.js 体积较大，只有遇到 PDF 发票时才按需加载 */
function loadPdfLib(): Promise<any> {
  if (!pdfLibPromise) {
    pdfLibPromise = (async () => {
      const lib: any = await import("pdfjs-dist");
      const worker: any = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
      lib.GlobalWorkerOptions.workerSrc = worker.default;
      return lib;
    })();
    pdfLibPromise.catch(() => { pdfLibPromise = null; });
  }
  return pdfLibPromise;
}

/** 载入发票整页：jpg/png 直接读原图，pdf 用 pdf.js 渲染首页 */
export async function loadInvoicePage(path: string): Promise<InvoicePage> {
  if (/\.pdf$/i.test(path)) {
    const pdfjsLib = await loadPdfLib();
    const b64 = await invoke<string>("read_file_base64", { path });
    const doc = await pdfjsLib.getDocument({ data: base64ToBytes(b64), isEvalSupported: false }).promise;
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(3, Math.max(1, 1800 / base.width));
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport } as any).promise;
    return { isPdf: true, canvas, pageUrl: canvas.toDataURL("image/png") };
  }

  const url = await readImageDataUrl(path);
  const img = await loadImage(url);
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  canvas.getContext("2d")!.drawImage(img, 0, 0);
  return { isPdf: false, canvas, pageUrl: url };
}

/**
 * 按相对坐标从整页画布裁剪，放大 + 灰度（不做二值化，实测二值化会丢小数点）。
 */
export function cropPageForOcr(
  page: HTMLCanvasElement,
  roi: { x: number; y: number; width: number; height: number },
  scale = 6,
): CropResult {
  const sx = Math.round(page.width * roi.x);
  const sy = Math.round(page.height * roi.y);
  const sw = Math.round(page.width * roi.width);
  const sh = Math.round(page.height * roi.height);

  const canvas = document.createElement("canvas");
  canvas.width = sw * scale;
  canvas.height = sh * scale;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(page, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);

  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = data.data;
  for (let i = 0; i < px.length; i += 4) {
    const gray = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    px[i] = px[i + 1] = px[i + 2] = gray;
  }
  ctx.putImageData(data, 0, 0);

  return { canvas, dataUrl: canvas.toDataURL("image/png") };
}

/** 从 OCR 文本中提取金额（优先带两位小数，取最后一个） */
export function parseAmount(text: string): number | null {
  const t = text.replace(/[^\d.,]/g, " ");
  const decimals = t.match(/\d{1,3}(?:,\d{3})*\.\d{2}|\d+\.\d{2}/g);
  const candidates = decimals || t.match(/\d+/g);
  if (!candidates || candidates.length === 0) return null;
  for (let i = candidates.length - 1; i >= 0; i--) {
    const n = Number(candidates[i].replace(/,/g, ""));
    if (Number.isFinite(n) && n > 0 && n < 1_000_000) {
      return Math.round(n * 100) / 100;
    }
  }
  return null;
}

export interface OcrResult {
  ok: boolean;
  amount: number | null;
  text: string;
  confidence: number;
  /** 裁剪区域（放大灰度后） */
  cropUrl: string;
  /** 整页图（图片原图 / PDF 渲染页） */
  pageUrl: string;
  isPdf: boolean;
  roi: { x: number; y: number; width: number; height: number };
}

/** 识别一张发票（jpg/png/pdf）的价税合计金额 */
export async function recognizeInvoiceFromPath(
  path: string,
  onProgress?: (p: number) => void,
): Promise<OcrResult> {
  const page = await loadInvoicePage(path);
  const roi = page.isPdf ? PDF_INVOICE_ROI : INVOICE_ROI;
  const { canvas, dataUrl } = cropPageForOcr(page.canvas, roi);

  const worker = await getWorker(onProgress);
  const { data } = await worker.recognize(canvas);
  const text = String(data?.text || "").replace(/\s+/g, "");
  const confidence = Number(data?.confidence || 0);
  const amount = parseAmount(text);
  // 置信度在这类小图上恒为 0，改用「文本是否恰好是 x.xx」做成功判定
  const ok = amount !== null && /^\d+\.\d{2}$/.test(text);

  return {
    ok,
    amount,
    text,
    confidence,
    cropUrl: dataUrl,
    pageUrl: page.pageUrl,
    isPdf: page.isPdf,
    roi,
  };
}
