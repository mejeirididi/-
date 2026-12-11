import type { UploadResponse } from '../types.ts';

const CONVERTER_STORAGE_KEY = 'maieverything_converter_id';

export function getOrCreateConverterId(): string {
  try {
    const existing = window.localStorage.getItem(CONVERTER_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      return existing;
    }
    const bytes = new Uint8Array(12);
    window.crypto.getRandomValues(bytes);
    const id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    window.localStorage.setItem(CONVERTER_STORAGE_KEY, id);
    return id;
  } catch {
    return 'guest_converter_fallback';
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, idx);
  return `${idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

export function formatThaiRelativeTime(isoDate: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoDate).getTime()) / 1000));
  if (diffSec < 60) return 'เมื่อสักครู่';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} นาทีที่แล้ว`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} ชั่วโมงที่แล้ว`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} วันที่แล้ว`;
  return new Date(isoDate).toLocaleDateString('th-TH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function getViewerUrl(id: string): string {
  return `${window.location.origin}/m/${encodeURIComponent(id)}`;
}

export function getRawUrl(id: string): string {
  return `${window.location.origin}/raw/${encodeURIComponent(id)}`;
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function uploadMediaWithProgress(
  file: File,
  converterId: string,
  onProgress: (percent: number) => void
): Promise<UploadResponse> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload');
    xhr.setRequestHeader('X-Converter-Id', converterId);

    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable && event.total > 0) {
        const pct = Math.min(99, Math.round((event.loaded / event.total) * 100));
        onProgress(pct);
      }
    });

    xhr.addEventListener('load', () => {
      try {
        const data = JSON.parse(xhr.responseText);
        if (xhr.status >= 200 && xhr.status < 300) {
          onProgress(100);
          resolve(data as UploadResponse);
        } else {
          reject(new Error(data?.error || 'ไม่สามารถแปลงไฟล์ได้ กรุณาลองใหม่อีกครั้ง'));
        }
      } catch {
        reject(new Error('เกิดข้อผิดพลาดจากเซิร์ฟเวอร์'));
      }
    });

    xhr.addEventListener('error', () => {
      reject(new Error('การเชื่อมต่อขัดข้อง ไม่สามารถอัปโหลดไฟล์ได้'));
    });

    const formData = new FormData();
    formData.append('file', file);
    xhr.send(formData);
  });
}
