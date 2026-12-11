import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, Copy, Download, ExternalLink, Film, Image as ImageIcon } from 'lucide-react';
import type { MediaItem } from '../types.ts';
import {
  copyToClipboard,
  formatBytes,
  formatThaiRelativeTime,
  getRawUrl,
  getViewerUrl,
} from '../utils/converter.ts';

interface MediaViewerProps {
  mediaId: string;
  onBackHome: () => void;
}

export function MediaViewer({ mediaId, onBackHome }: MediaViewerProps) {
  const [item, setItem] = useState<MediaItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedType, setCopiedType] = useState<'viewer' | 'raw' | null>(null);
  const [mediaLoadError, setMediaLoadError] = useState(false);
  const trackedRef = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setMediaLoadError(false);

    const shouldTrack = trackedRef.current !== mediaId;
    trackedRef.current = mediaId;

    fetch(`/api/media/${encodeURIComponent(mediaId)}${shouldTrack ? '?track=1' : ''}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'ไม่พบไฟล์ที่คุณต้องการเปิดดู');
        }
        return data as { item: MediaItem };
      })
      .then((data) => {
        if (active) {
          setItem(data.item);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'ไม่พบไฟล์นี้ในระบบ');
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [mediaId]);

  const handleCopy = async (type: 'viewer' | 'raw') => {
    if (!item) return;
    const url = type === 'viewer' ? getViewerUrl(item.id) : getRawUrl(item.id);
    const ok = await copyToClipboard(url);
    if (ok) {
      setCopiedType(type);
      window.setTimeout(() => setCopiedType((cur) => (cur === type ? null : cur)), 2000);
    }
  };

  return (
    <div className="min-h-screen bg-[#080612] text-[#F4F1FF]">
      <header className="border-b border-violet-300/12 bg-[#080612]/90 backdrop-blur-md">
        <div className="max-w-[1200px] mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={onBackHome}
            className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 hover:text-violet-300 transition-colors cursor-pointer"
          >
            Maieverything-แปลงลิงค์
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm text-violet-200/75">
            <button
              type="button"
              onClick={onBackHome}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              หน้าแรก
            </button>
          </nav>

          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-violet-600 hover:bg-violet-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>แปลงไฟล์ใหม่</span>
          </button>
        </div>
      </header>

      <main className="max-w-[1040px] mx-auto px-6 py-10">
        {loading && (
          <div className="rounded-2xl border border-violet-300/12 bg-[#110D20] p-8 space-y-6">
            <div className="h-7 w-56 rounded bg-violet-300/10 animate-pulse" />
            <div className="h-[420px] w-full rounded-xl bg-violet-300/10 animate-pulse" />
            <div className="h-10 w-full rounded-lg bg-violet-300/10 animate-pulse" />
          </div>
        )}

        {!loading && error && (
          <div className="rounded-2xl border border-violet-300/12 bg-[#110D20] p-10 text-center space-y-4">
            <h1 className="text-2xl font-semibold text-white">ไม่พบสื่อจากลิงค์นี้</h1>
            <p className="text-sm text-violet-200/70 max-w-md mx-auto">{error}</p>
            <div className="pt-2">
              <button
                type="button"
                onClick={onBackHome}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-violet-600 hover:bg-violet-500 rounded-lg transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>กลับไปแปลงวิดีโอหรือภาพ</span>
              </button>
            </div>
          </div>
        )}

        {!loading && item && (
          <div className="space-y-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center gap-2 text-xs text-violet-200/70">
                  <span className="inline-flex items-center gap-1.5">
                    {item.mediaType === 'video' ? (
                      <Film className="w-3.5 h-3.5 text-violet-400" />
                    ) : (
                      <ImageIcon className="w-3.5 h-3.5 text-violet-400" />
                    )}
                    {item.mediaType === 'video' ? 'วิดีโอ' : 'รูปภาพ'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{formatBytes(item.size)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatThaiRelativeTime(item.createdAt)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">เปิดดู {item.views.toLocaleString('th-TH')} ครั้ง</span>
                </div>
                <h1 className="text-2xl font-semibold text-white truncate">{item.originalName}</h1>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <a
                  href={`/raw/${encodeURIComponent(item.id)}?download=1`}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-violet-100 border border-violet-300/20 hover:bg-violet-500/15 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-4 h-4" />
                  <span>ดาวน์โหลดไฟล์</span>
                </a>
                <a
                  href={getRawUrl(item.id)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-violet-600 hover:bg-violet-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>เปิดไฟล์ต้นฉบับ</span>
                </a>
              </div>
            </div>

            <div className="rounded-2xl border border-violet-300/15 bg-[#0D0A19] overflow-hidden">
              <div className="flex items-center justify-center bg-[#06040D] min-h-[340px] max-h-[70vh] p-4">
                {mediaLoadError ? (
                  <div className="text-center py-16 space-y-2">
                    <p className="text-sm text-violet-200/80">ไม่สามารถแสดงตัวอย่างไฟล์ในเบราว์เซอร์ได้</p>
                    <a
                      href={`/raw/${encodeURIComponent(item.id)}?download=1`}
                      className="inline-flex items-center gap-2 text-sm text-violet-300 hover:text-white underline"
                    >
                      ดาวน์โหลดไฟล์เพื่อเปิดดู
                    </a>
                  </div>
                ) : item.mediaType === 'video' ? (
                  <video
                    src={`/raw/${encodeURIComponent(item.id)}`}
                    controls
                    playsInline
                    onError={() => setMediaLoadError(true)}
                    className="max-h-[65vh] w-auto max-w-full rounded-lg bg-black"
                  />
                ) : (
                  <img
                    src={`/raw/${encodeURIComponent(item.id)}`}
                    alt={item.originalName}
                    referrerPolicy="no-referrer"
                    onError={() => setMediaLoadError(true)}
                    className="max-h-[65vh] w-auto max-w-full object-contain rounded-lg"
                  />
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-violet-300/12 bg-[#110D20] p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="block text-xs text-violet-200/70">ลิงค์สำหรับแชร์หน้าดูไฟล์</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={getViewerUrl(item.id)}
                    aria-label="ลิงค์สำหรับแชร์หน้าดูไฟล์"
                    className="w-full px-3 py-2 text-xs font-mono text-violet-100 bg-[#080612] border border-violet-300/15 rounded-lg focus:outline-none focus:border-violet-400"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopy('viewer')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-violet-600 hover:bg-violet-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copiedType === 'viewer' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedType === 'viewer' ? 'คัดลอกแล้ว' : 'คัดลอก'}</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-xs text-violet-200/70">ลิงค์ตรงไฟล์ (Direct Media URL)</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={getRawUrl(item.id)}
                    aria-label="ลิงค์ตรงไฟล์"
                    className="w-full px-3 py-2 text-xs font-mono text-violet-100 bg-[#080612] border border-violet-300/15 rounded-lg focus:outline-none focus:border-violet-400"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopy('raw')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-violet-100 border border-violet-300/20 hover:bg-violet-500/15 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copiedType === 'raw' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedType === 'raw' ? 'คัดลอกแล้ว' : 'คัดลอก'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
