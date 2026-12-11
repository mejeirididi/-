import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, DragEvent } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Link2,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { MediaViewer } from './components/MediaViewer.tsx';
import { SpaceImage } from './components/SpaceImage.tsx';
import type { ConversionStats, LinksResponse, MediaItem } from './types.ts';
import {
  copyToClipboard,
  formatBytes,
  formatThaiRelativeTime,
  getOrCreateConverterId,
  getRawUrl,
  getViewerUrl,
  uploadMediaWithProgress,
} from './utils/converter.ts';

const SPACE_ARTWORKS = [
  {
    id: 'nebula-hero',
    title: 'เนบิวลาอวกาศสีม่วง',
    subtitle: 'กลุ่มเมฆฝุ่นดาวและแสงม่วงเข้มในห้วงอวกาศลึก · 16:9',
    filename: 'maieverything-cosmic-nebula.jpg',
    src: '/src/assets/images/space_purple_hero_1796988962263.jpg',
  },
  {
    id: 'ringed-planet',
    title: 'ดาวเคราะห์วงแหวนอเมทิสต์',
    subtitle: 'ดาวเคราะห์สีม่วงเข้มล้อมด้วยวงแหวนแสงลาเวนเดอร์ · 4:3',
    filename: 'maieverything-violet-planet.jpg',
    src: '/src/assets/images/space_purple_portal_1796988962810.jpg',
  },
  {
    id: 'spiral-galaxy',
    title: 'กาแล็กซีก้นหอยอัลตราไวโอเลต',
    subtitle: 'ดาราจักรก้นหอยสีม่วงครามท่ามกลางกลุ่มดาว · 4:3',
    filename: 'maieverything-ultraviolet-galaxy.jpg',
    src: '/src/assets/images/space_purple_nebula_1796988965004.jpg',
  },
];

const INITIAL_STATS: ConversionStats = {
  totalPeople: 0,
  totalLinks: 0,
  totalImages: 0,
  totalVideos: 0,
  totalViews: 0,
};

function extractMediaIdFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/m\/([a-zA-Z0-9_-]{4,24})\/?$/);
  return match ? match[1] : null;
}

export default function App() {
  const [routeMediaId, setRouteMediaId] = useState<string | null>(() =>
    extractMediaIdFromPath(window.location.pathname)
  );
  const [converterId] = useState<string>(() => getOrCreateConverterId());

  const [stats, setStats] = useState<ConversionStats>(INITIAL_STATS);
  const [myLinks, setMyLinks] = useState<MediaItem[]>([]);
  const [loadingLinks, setLoadingLinks] = useState(true);

  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [pendingPreview, setPendingPreview] = useState<{
    url: string;
    name: string;
    size: number;
    mediaType: 'image' | 'video';
  } | null>(null);
  const [latestResult, setLatestResult] = useState<MediaItem | null>(null);

  const [filterType, setFilterType] = useState<'all' | 'image' | 'video'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [convertingSampleId, setConvertingSampleId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onPopState = () => {
      setRouteMediaId(extractMediaIdFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateToMedia = useCallback((id: string) => {
    window.history.pushState({}, '', `/m/${encodeURIComponent(id)}`);
    setRouteMediaId(id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const navigateHome = useCallback(() => {
    window.history.pushState({}, '', '/');
    setRouteMediaId(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const fetchLinksAndStats = useCallback(async () => {
    try {
      const res = await fetch('/api/links', {
        headers: {
          'X-Converter-Id': converterId,
        },
      });
      if (!res.ok) return;
      const data = (await res.json()) as LinksResponse;
      setMyLinks(data.items);
      setStats(data.stats);
    } catch {
      // Ignore transient polling errors
    } finally {
      setLoadingLinks(false);
    }
  }, [converterId]);

  useEffect(() => {
    fetchLinksAndStats();
    const timer = window.setInterval(() => {
      fetch('/api/stats')
        .then((res) => (res.ok ? res.json() : null))
        .then((nextStats: ConversionStats | null) => {
          if (nextStats) setStats(nextStats);
        })
        .catch(() => {});
    }, 15000);
    return () => window.clearInterval(timer);
  }, [fetchLinksAndStats, routeMediaId]);

  useEffect(() => {
    return () => {
      if (pendingPreview?.url) {
        URL.revokeObjectURL(pendingPreview.url);
      }
    };
  }, [pendingPreview]);

  const handleCopy = async (key: string, text: string) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 2000);
    }
  };

  const processFile = async (file: File) => {
    setUploadError(null);
    setLatestResult(null);

    const isImage = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'].includes(
      file.type
    );
    const isVideo = ['video/mp4', 'video/webm', 'video/quicktime'].includes(file.type);

    if (!isImage && !isVideo) {
      setUploadError('รองรับเฉพาะไฟล์ภาพ (JPG, PNG, WEBP, GIF) และวิดีโอ (MP4, WEBM, MOV)');
      return;
    }

    if (file.size > 50 * 1024 * 1024) {
      setUploadError('ไฟล์มีขนาดใหญ่เกิน 50 MB กรุณาเลือกไฟล์ที่เล็กลง');
      return;
    }

    const previewUrl = URL.createObjectURL(file);
    setPendingPreview({
      url: previewUrl,
      name: file.name,
      size: file.size,
      mediaType: isVideo ? 'video' : 'image',
    });

    setUploading(true);
    setUploadProgress(0);

    try {
      const result = await uploadMediaWithProgress(file, converterId, setUploadProgress);
      setLatestResult(result.item);
      setStats(result.stats);
      setMyLinks((prev) => [result.item, ...prev.filter((i) => i.id !== result.item.id)]);
    } catch (err: unknown) {
      setUploadError(err instanceof Error ? err.message : 'ไม่สามารถสร้างลิงค์ได้ กรุณาลองใหม่');
    } finally {
      setUploading(false);
    }
  };

  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void processFile(file);
    }
    e.target.value = '';
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processFile(file);
    }
  };

  const handleConvertSampleSpaceImage = async (artwork: (typeof SPACE_ARTWORKS)[number]) => {
    setConvertingSampleId(artwork.id);
    setUploadError(null);
    try {
      const response = await fetch(artwork.src);
      const blob = await response.blob();
      const file = new File([blob], artwork.filename, { type: blob.type || 'image/jpeg' });
      await processFile(file);
      document.getElementById('converter')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch {
      setUploadError('ไม่สามารถแปลงภาพตัวอย่างได้ กรุณาลองใหม่อีกครั้ง');
    } finally {
      setConvertingSampleId(null);
    }
  };

  const handleDeleteLink = async (id: string) => {
    try {
      const res = await fetch(`/api/media/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: {
          'X-Converter-Id': converterId,
        },
      });
      if (!res.ok) return;
      const data = (await res.json()) as { ok: boolean; stats: ConversionStats };
      setMyLinks((prev) => prev.filter((item) => item.id !== id));
      setStats(data.stats);
      if (latestResult?.id === id) {
        setLatestResult(null);
      }
    } catch {
      // Ignore transient errors
    }
  };

  const filteredLinks = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return myLinks.filter((item) => {
      if (filterType !== 'all' && item.mediaType !== filterType) return false;
      if (!query) return true;
      return (
        item.originalName.toLowerCase().includes(query) ||
        item.id.toLowerCase().includes(query)
      );
    });
  }, [myLinks, filterType, searchQuery]);

  if (routeMediaId) {
    return <MediaViewer mediaId={routeMediaId} onBackHome={navigateHome} />;
  }

  return (
    <div className="min-h-screen bg-[#080612] text-[#F4F1FF]">
      {/* Top Bar Contract: 3 clean zones separated by gap-8 */}
      <header className="sticky top-0 z-40 border-b border-violet-300/12 bg-[#080612]/85 backdrop-blur-md">
        <div className="max-w-[1200px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            Maieverything-แปลงลิงค์
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-violet-200/75">
            <a
              href="#converter"
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              แปลงไฟล์
            </a>
            <a
              href="#stats"
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              สถิติผู้แปลง
            </a>
            <a
              href="#my-links"
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              ลิงค์ของฉัน
            </a>
            <a
              href="#space-gallery"
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              ภาพอวกาศ
            </a>
          </nav>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-violet-600 hover:bg-violet-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-400"
          >
            <Upload className="w-4 h-4" />
            <span>อัปโหลดไฟล์</span>
          </button>
        </div>
      </header>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
        onChange={handleFileInputChange}
        className="hidden"
      />

      {/* Hero Section with Purple Space Panorama Backdrop */}
      <section id="top" className="relative overflow-hidden border-b border-violet-300/10">
        <div className="absolute inset-0 pointer-events-none">
          <SpaceImage
            src="/src/assets/images/space_purple_hero_1796988962263.jpg"
            alt="เนบิวลาอวกาศสีม่วงพื้นหลัง"
            className="w-full h-full object-cover opacity-45"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#080612]/65 via-[#080612]/80 to-[#080612]" />
        </div>

        <div className="relative max-w-[1200px] mx-auto px-6 pt-12 pb-14 lg:pt-16 lg:pb-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
            {/* Left Column: Editorial Intro + Space Portal Artwork */}
            <div className="lg:col-span-5 flex flex-col justify-between gap-6">
              <div className="space-y-4">
                <p className="text-xs font-medium tracking-wide text-violet-300">
                  Maieverything-แปลงลิงค์ · ระบบแปลงสื่ออวกาศสีม่วง
                </p>
                <h1
                  className="font-bold tracking-tight text-white leading-[1.15] [text-wrap:balance]"
                  style={{ fontSize: 'clamp(2rem, 3.6vw, 3.15rem)' }}
                >
                  แปลงวิดีโอและภาพ เป็นลิงค์พร้อมแชร์
                </h1>
                <p className="text-base text-violet-100/80 leading-relaxed max-w-prose">
                  อัปโหลดภาพหรือวิดีโอของคุณเพื่อรับลิงค์หน้าเปิดดูและลิงค์ไฟล์ตรงทันที
                  รองรับการใช้งานข้ามอุปกรณ์ พร้อมนับจำนวนผู้ที่แปลงแล้วแบบเรียลไทม์
                </p>
              </div>

              <div className="rounded-2xl border border-violet-300/15 bg-[#110D20]/90 overflow-hidden">
                <div className="aspect-[16/9] w-full overflow-hidden bg-[#0D0A19]">
                  <SpaceImage
                    src="/src/assets/images/space_purple_portal_1796988962810.jpg"
                    alt="ดาวเคราะห์วงแหวนอเมทิสต์ในห้วงอวกาศสีม่วง"
                    className="w-full h-full object-cover"
                    fallbackLabel="ภาพอวกาศสีม่วง Maieverything"
                  />
                </div>
                <div className="px-4 py-3 flex items-center justify-between gap-4 border-t border-violet-300/10 text-xs text-violet-200/75">
                  <span>รองรับ JPG, PNG, WEBP, GIF, MP4, WEBM, MOV</span>
                  <span className="font-mono tabular-nums text-violet-200 shrink-0">สูงสุด 50 MB</span>
                </div>
              </div>
            </div>

            {/* Right Column: Primary Focal Anchor — Drag & Drop Link Converter */}
            <div
              id="converter"
              className="lg:col-span-7 flex flex-col justify-between rounded-2xl border border-violet-300/18 bg-[#110D20]/95 p-6 lg:p-8"
            >
              <div className="flex items-center justify-between gap-4 mb-5">
                <div>
                  <h2 className="text-xl font-semibold text-white">สตูดิโอแปลงไฟล์เป็นลิงค์</h2>
                  <p className="text-sm text-violet-200/70 mt-0.5">
                    ลากไฟล์มาวางหรือคลิกเพื่ออัปโหลด ระบบจะสร้างลิงค์ให้ทันที
                  </p>
                </div>
                {latestResult && (
                  <button
                    type="button"
                    onClick={() => {
                      setLatestResult(null);
                      setPendingPreview(null);
                      setUploadError(null);
                    }}
                    className="px-3.5 py-1.5 text-xs font-medium text-violet-100 border border-violet-300/20 hover:bg-violet-500/15 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    แปลงไฟล์ใหม่
                  </button>
                )}
              </div>

              {!latestResult ? (
                <div
                  onDragEnter={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragActive(true);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragActive(true);
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragActive(false);
                  }}
                  onDrop={handleDrop}
                  onClick={() => {
                    if (!uploading) fileInputRef.current?.click();
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && !uploading) {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  aria-label="พื้นที่อัปโหลดไฟล์ภาพหรือวิดีโอ"
                  className={`flex-1 min-h-[290px] rounded-xl border border-dashed transition-colors flex flex-col items-center justify-center p-6 text-center cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-400 ${
                    dragActive
                      ? 'border-violet-400 bg-violet-500/15'
                      : 'border-violet-300/25 bg-[#0A0716]/85 hover:border-violet-400/60 hover:bg-[#130E26]'
                  }`}
                >
                  {uploading && pendingPreview ? (
                    <div className="w-full max-w-md space-y-4">
                      <div className="mx-auto w-28 h-20 rounded-lg overflow-hidden border border-violet-300/20 bg-black flex items-center justify-center">
                        {pendingPreview.mediaType === 'video' ? (
                          <video src={pendingPreview.url} className="w-full h-full object-cover" muted />
                        ) : (
                          <img
                            src={pendingPreview.url}
                            alt={pendingPreview.name}
                            className="w-full h-full object-cover"
                          />
                        )}
                      </div>
                      <div className="space-y-1">
                        <p className="text-sm font-medium text-white truncate">{pendingPreview.name}</p>
                        <p className="text-xs text-violet-200/70 font-mono tabular-nums">
                          กำลังอัปโหลดและสร้างลิงค์ · {uploadProgress}%
                        </p>
                      </div>
                      <div className="w-full h-2 rounded-full bg-violet-950 overflow-hidden">
                        <div
                          className="h-full bg-violet-500 transition-[width] duration-150"
                          style={{ width: `${uploadProgress}%` }}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-4 max-w-sm">
                      <div className="mx-auto w-12 h-12 rounded-xl bg-violet-500/15 border border-violet-400/25 flex items-center justify-center text-violet-300">
                        <Upload className="w-6 h-6" />
                      </div>
                      <div className="space-y-1.5">
                        <p className="text-base font-medium text-white">
                          วางไฟล์วิดีโอหรือภาพที่นี่ หรือคลิกเพื่อเลือกไฟล์
                        </p>
                        <p className="text-xs text-violet-200/65">
                          รองรับภาพนิ่ง ภาพเคลื่อนไหว GIF และวิดีโอ MP4 / WEBM / MOV
                        </p>
                      </div>
                      <div>
                        <span className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-violet-600 hover:bg-violet-500 rounded-lg transition-colors">
                          เลือกไฟล์จากเครื่อง
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex-1 flex flex-col justify-between gap-5 rounded-xl border border-violet-400/30 bg-[#0A0716] p-5">
                  <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center">
                    <div className="w-full sm:w-32 h-24 rounded-lg overflow-hidden bg-black border border-violet-300/15 shrink-0 flex items-center justify-center">
                      {latestResult.mediaType === 'video' ? (
                        <video
                          src={getRawUrl(latestResult.id)}
                          controls
                          playsInline
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <img
                          src={getRawUrl(latestResult.id)}
                          alt={latestResult.originalName}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-xs text-emerald-300 font-medium">สร้างลิงค์สำเร็จแล้ว</p>
                      <h3 className="text-base font-semibold text-white truncate">
                        {latestResult.originalName}
                      </h3>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-violet-200/70">
                        <span>{latestResult.mediaType === 'video' ? 'วิดีโอ' : 'รูปภาพ'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{formatBytes(latestResult.size)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">ID: {latestResult.id}</span>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-3 pt-2 border-t border-violet-300/10">
                    <div className="space-y-1.5">
                      <label className="block text-xs text-violet-200/75">ลิงค์สำหรับแชร์หน้าเปิดดู</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          readOnly
                          value={getViewerUrl(latestResult.id)}
                          aria-label="ลิงค์สำหรับแชร์หน้าเปิดดู"
                          className="w-full px-3 py-2 text-xs font-mono text-white bg-[#130E24] border border-violet-300/18 rounded-lg focus:outline-none focus:border-violet-400"
                        />
                        <button
                          type="button"
                          onClick={() => handleCopy(`latest-v-${latestResult.id}`, getViewerUrl(latestResult.id))}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-violet-600 hover:bg-violet-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {copiedKey === `latest-v-${latestResult.id}` ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {copiedKey === `latest-v-${latestResult.id}` ? 'คัดลอกแล้ว' : 'คัดลอกลิงค์'}
                          </span>
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-xs text-violet-200/75">ลิงค์ตรงไฟล์ (Direct URL)</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          readOnly
                          value={getRawUrl(latestResult.id)}
                          aria-label="ลิงค์ตรงไฟล์"
                          className="w-full px-3 py-2 text-xs font-mono text-violet-100 bg-[#130E24] border border-violet-300/18 rounded-lg focus:outline-none focus:border-violet-400"
                        />
                        <button
                          type="button"
                          onClick={() => handleCopy(`latest-r-${latestResult.id}`, getRawUrl(latestResult.id))}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-violet-100 border border-violet-300/20 hover:bg-violet-500/15 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {copiedKey === `latest-r-${latestResult.id}` ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {copiedKey === `latest-r-${latestResult.id}` ? 'คัดลอกแล้ว' : 'คัดลอกตรง'}
                          </span>
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => navigateToMedia(latestResult.id)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-violet-300 hover:text-white transition-colors cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>เปิดดูหน้าลิงค์นี้</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-violet-200/80 hover:text-white transition-colors cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>อัปโหลดไฟล์ถัดไป</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {uploadError && (
                <p
                  role="alert"
                  className="mt-4 text-xs text-rose-300 bg-rose-500/10 border border-rose-400/25 rounded-lg px-3.5 py-2.5"
                >
                  {uploadError}
                </p>
              )}
            </div>
          </div>

          {/* Full-Width 4-Column KPI Strip Below Hero (Live Conversion Counter) */}
          <div
            id="stats"
            className="mt-8 rounded-2xl border border-violet-300/15 bg-[#110D20]/90 grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-violet-300/12"
          >
            <div className="p-5 lg:px-6">
              <p className="text-xs text-violet-200/70">จำนวนผู้แปลงทั้งหมด</p>
              <p className="mt-1.5 text-2xl sm:text-3xl font-semibold font-mono tabular-nums text-white">
                {stats.totalPeople.toLocaleString('th-TH')}
                <span className="text-sm font-normal text-violet-300 ml-1.5">คน</span>
              </p>
            </div>

            <div className="p-5 lg:px-6">
              <p className="text-xs text-violet-200/70">ลิงค์ที่สร้างแล้วทั้งหมด</p>
              <p className="mt-1.5 text-2xl sm:text-3xl font-semibold font-mono tabular-nums text-white">
                {stats.totalLinks.toLocaleString('th-TH')}
                <span className="text-sm font-normal text-violet-300 ml-1.5">ลิงค์</span>
              </p>
            </div>

            <div className="p-5 lg:px-6">
              <p className="text-xs text-violet-200/70">ไฟล์ภาพที่แปลงแล้ว</p>
              <p className="mt-1.5 text-2xl sm:text-3xl font-semibold font-mono tabular-nums text-white">
                {stats.totalImages.toLocaleString('th-TH')}
                <span className="text-sm font-normal text-violet-300 ml-1.5">ภาพ</span>
              </p>
            </div>

            <div className="p-5 lg:px-6">
              <p className="text-xs text-violet-200/70">ไฟล์วิดีโอที่แปลงแล้ว</p>
              <p className="mt-1.5 text-2xl sm:text-3xl font-semibold font-mono tabular-nums text-white">
                {stats.totalVideos.toLocaleString('th-TH')}
                <span className="text-sm font-normal text-violet-300 ml-1.5">วิดีโอ</span>
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Main Content Container */}
      <main className="max-w-[1200px] mx-auto px-6 py-14 space-y-16">
        {/* Section: My Converted Links */}
        <section id="my-links" className="space-y-6">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-2xl font-semibold text-white">ลิงค์ที่คุณแปลงไว้</h2>
              <p className="text-sm text-violet-200/70">
                จัดการและคัดลอกลิงค์ทั้งหมดที่สร้างจากเบราว์เซอร์นี้ · ยอดเปิดดูสะสมทั้งระบบ{' '}
                <span className="font-mono tabular-nums text-violet-100">
                  {stats.totalViews.toLocaleString('th-TH')}
                </span>{' '}
                ครั้ง
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <div className="relative">
                <Search className="w-4 h-4 text-violet-300/60 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ค้นหาชื่อไฟล์หรือรหัส..."
                  aria-label="ค้นหาชื่อไฟล์หรือรหัส"
                  className="w-full sm:w-56 pl-9 pr-3 py-2 text-sm text-white placeholder:text-violet-200/45 bg-[#110D20] border border-violet-300/15 rounded-lg focus:outline-none focus:border-violet-400"
                />
              </div>

              <div className="inline-flex items-center gap-1 p-1 bg-[#110D20] border border-violet-300/15 rounded-lg self-start">
                <button
                  type="button"
                  onClick={() => setFilterType('all')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    filterType === 'all'
                      ? 'bg-violet-600 text-white'
                      : 'text-violet-200/70 hover:text-white'
                  }`}
                >
                  ทั้งหมด
                </button>
                <button
                  type="button"
                  onClick={() => setFilterType('image')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    filterType === 'image'
                      ? 'bg-violet-600 text-white'
                      : 'text-violet-200/70 hover:text-white'
                  }`}
                >
                  ภาพ
                </button>
                <button
                  type="button"
                  onClick={() => setFilterType('video')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    filterType === 'video'
                      ? 'bg-violet-600 text-white'
                      : 'text-violet-200/70 hover:text-white'
                  }`}
                >
                  วิดีโอ
                </button>
              </div>
            </div>
          </div>

          {loadingLinks ? (
            <div className="rounded-2xl border border-violet-300/12 bg-[#110D20] divide-y divide-violet-300/10">
              {[0, 1, 2].map((row) => (
                <div key={row} className="p-4 flex items-center gap-4">
                  <div className="w-16 h-12 rounded-lg bg-violet-300/10 animate-pulse shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 w-48 rounded bg-violet-300/10 animate-pulse" />
                    <div className="h-3 w-32 rounded bg-violet-300/10 animate-pulse" />
                  </div>
                </div>
              ))}
            </div>
          ) : filteredLinks.length === 0 ? (
            <div className="rounded-2xl border border-violet-300/12 bg-[#110D20] p-10 text-center space-y-3">
              <div className="mx-auto w-11 h-11 rounded-xl bg-violet-500/12 border border-violet-400/20 flex items-center justify-center text-violet-300">
                <Link2 className="w-5 h-5" />
              </div>
              <h3 className="text-base font-medium text-white">
                {myLinks.length === 0 ? 'ยังไม่มีลิงค์ที่คุณแปลงไว้' : 'ไม่พบลิงค์ที่ตรงกับคำค้นหา'}
              </h3>
              <p className="text-sm text-violet-200/65 max-w-md mx-auto">
                {myLinks.length === 0
                  ? 'อัปโหลดวิดีโอหรือภาพจากสตูดิโอด้านบน หรือทดลองแปลงภาพอวกาศสีม่วงด้านล่างเพื่อสร้างลิงค์แรกของคุณ'
                  : 'ลองเปลี่ยนคำค้นหาหรือสลับตัวกรองประเภทไฟล์'}
              </p>
              {myLinks.length === 0 && (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-violet-600 hover:bg-violet-500 rounded-lg transition-colors cursor-pointer"
                  >
                    <Upload className="w-4 h-4" />
                    <span>เลือกไฟล์แรกของคุณ</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-2xl border border-violet-300/12 bg-[#110D20] divide-y divide-violet-300/10 overflow-hidden">
              {filteredLinks.map((item) => {
                const viewerUrl = getViewerUrl(item.id);
                const rawUrl = getRawUrl(item.id);
                return (
                  <div
                    key={item.id}
                    className="p-4 sm:px-6 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-violet-500/[0.04] transition-colors"
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      <button
                        type="button"
                        onClick={() => navigateToMedia(item.id)}
                        className="w-16 h-12 rounded-lg overflow-hidden bg-[#080612] border border-violet-300/15 shrink-0 flex items-center justify-center cursor-pointer"
                        aria-label={`เปิดดู ${item.originalName}`}
                      >
                        {item.mediaType === 'video' ? (
                          <Film className="w-5 h-5 text-violet-300" />
                        ) : (
                          <img
                            src={rawUrl}
                            alt={item.originalName}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        )}
                      </button>

                      <div className="min-w-0 space-y-1">
                        <button
                          type="button"
                          onClick={() => navigateToMedia(item.id)}
                          className="block text-sm font-medium text-white hover:text-violet-300 transition-colors truncate max-w-full text-left cursor-pointer"
                        >
                          {item.originalName}
                        </button>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-violet-200/65">
                          <span className="inline-flex items-center gap-1">
                            {item.mediaType === 'video' ? (
                              <Film className="w-3 h-3 text-violet-400" />
                            ) : (
                              <ImageIcon className="w-3 h-3 text-violet-400" />
                            )}
                            {item.mediaType === 'video' ? 'วิดีโอ' : 'รูปภาพ'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{formatBytes(item.size)}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatThaiRelativeTime(item.createdAt)}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            เปิดดู {item.views.toLocaleString('th-TH')} ครั้ง
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCopy(`row-v-${item.id}`, viewerUrl)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-violet-600 hover:bg-violet-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {copiedKey === `row-v-${item.id}` ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedKey === `row-v-${item.id}` ? 'คัดลอกแล้ว' : 'คัดลอกลิงค์'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleCopy(`row-r-${item.id}`, rawUrl)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-violet-100 border border-violet-300/20 hover:bg-violet-500/15 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {copiedKey === `row-r-${item.id}` ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Link2 className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedKey === `row-r-${item.id}` ? 'คัดลอกตรงแล้ว' : 'ลิงค์ตรง'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => navigateToMedia(item.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-violet-100 border border-violet-300/20 hover:bg-violet-500/15 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>เปิดดู</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteLink(item.id)}
                        aria-label={`ลบลิงค์ ${item.originalName}`}
                        className="inline-flex items-center justify-center p-2 text-violet-200/70 hover:text-rose-300 border border-violet-300/15 hover:border-rose-400/35 rounded-lg transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Section: Purple Space Visual Showcase & Instant Test Converter */}
        <section id="space-gallery" className="space-y-6">
          <div className="space-y-1">
            <h2 className="text-2xl font-semibold text-white">ชุดภาพแนวอวกาศสีม่วง</h2>
            <p className="text-sm text-violet-200/70">
              ภาพประกอบธีมจักรวาลสีม่วงสำหรับเว็บ Maieverything-แปลงลิงค์ สามารถดาวน์โหลดหรือกดทดสอบแปลงเป็นลิงค์ได้ทันที
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {SPACE_ARTWORKS.map((art) => (
              <article
                key={art.id}
                className="rounded-2xl border border-violet-300/12 bg-[#110D20] overflow-hidden flex flex-col justify-between"
              >
                <div>
                  <div className="aspect-[4/3] w-full overflow-hidden bg-[#080612]">
                    <SpaceImage
                      src={art.src}
                      alt={art.title}
                      className="w-full h-full object-cover"
                      fallbackLabel={art.title}
                    />
                  </div>
                  <div className="p-5 space-y-1.5">
                    <h3 className="text-base font-semibold text-white">{art.title}</h3>
                    <p className="text-xs text-violet-200/70 leading-relaxed">{art.subtitle}</p>
                  </div>
                </div>

                <div className="px-5 pb-5 flex items-center gap-2.5">
                  <button
                    type="button"
                    disabled={convertingSampleId === art.id || uploading}
                    onClick={() => handleConvertSampleSpaceImage(art)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-violet-600 hover:bg-violet-500 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>
                      {convertingSampleId === art.id ? 'กำลังสร้างลิงค์...' : 'แปลงเป็นลิงค์ทดสอบ'}
                    </span>
                  </button>

                  <a
                    href={art.src}
                    download={art.filename}
                    aria-label={`ดาวน์โหลด ${art.title}`}
                    className="inline-flex items-center justify-center p-2 text-violet-100 border border-violet-300/20 hover:bg-violet-500/15 rounded-lg transition-colors shrink-0"
                  >
                    <Download className="w-4 h-4" />
                  </a>
                </div>
              </article>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-violet-300/10 bg-[#070510]">
        <div className="max-w-[1200px] mx-auto px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-violet-200/60">
          <span>Maieverything-แปลงลิงค์ · แปลงวิดีโอและภาพเป็นลิงค์พร้อมแชร์ในธีมอวกาศสีม่วง</span>
          <span className="font-mono tabular-nums">
            แปลงแล้ว {stats.totalPeople.toLocaleString('th-TH')} คน · {stats.totalLinks.toLocaleString('th-TH')} ลิงค์
          </span>
        </div>
      </footer>
    </div>
  );
}
