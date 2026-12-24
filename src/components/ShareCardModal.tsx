import { Check, Copy, Download, Share2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Locale } from '../types';

export interface ShareCardData {
  kind: 'score' | 'brief';
  title: string;
  subtitle: string;
  primaryStat: string;
  primaryLabel: string;
  stats: Array<{ label: string; value: string }>;
  shareText: string;
  shareUrl: string;
}

interface ShareCardModalProps {
  open: boolean;
  locale: Locale;
  data: ShareCardData | null;
  onClose: () => void;
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number
): number {
  const words = String(text || '').split(/\s+/);
  let line = '';
  let drawn = 0;
  let curY = y;
  for (let i = 0; i < words.length; i++) {
    const testLine = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(testLine).width > maxWidth && line) {
      drawn += 1;
      if (drawn >= maxLines) {
        ctx.fillText(`${line.slice(0, -1)}…`, x, curY);
        return curY + lineHeight;
      }
      ctx.fillText(line, x, curY);
      line = words[i];
      curY += lineHeight;
    } else {
      line = testLine;
    }
  }
  if (line) {
    ctx.fillText(line, x, curY);
    curY += lineHeight;
  }
  return curY;
}

export function ShareCardModal({ open, locale, data, onClose }: ShareCardModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open || !data || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = 1080;
    const h = 600;
    canvas.width = w;
    canvas.height = h;

    // Gradient background
    const grad = ctx.createLinearGradient(0, 0, w, h);
    if (data.kind === 'score') {
      grad.addColorStop(0, '#0f172a');
      grad.addColorStop(0.55, '#1e3a8a');
      grad.addColorStop(1, '#065f46');
    } else {
      grad.addColorStop(0, '#1e3a8a');
      grad.addColorStop(0.6, '#0f766e');
      grad.addColorStop(1, '#064e3b');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Top RGB accent bar
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(0, 0, w / 3, 10);
    ctx.fillStyle = '#10b981';
    ctx.fillRect(w / 3, 0, w / 3, 10);
    ctx.fillStyle = '#3b82f6';
    ctx.fillRect((2 * w) / 3, 0, w / 3, 10);

    // Subtle decorative border
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 2;
    ctx.strokeRect(36, 36, w - 72, h - 72);

    // Brand badge
    ctx.fillStyle = '#93c5fd';
    ctx.font = 'bold 24px "IBM Plex Mono", monospace';
    ctx.fillText(data.kind === 'score' ? 'TAIYARIDESK · MOCK SCORECARD' : 'TAIYARIDESK · DAILY BRIEF', 76, 98);

    // Headline
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 42px "Plus Jakarta Sans", sans-serif';
    const afterTitleY = wrapCanvasText(ctx, data.title, 76, 168, w - 420, 52, 2);

    ctx.fillStyle = 'rgba(226,232,240,0.88)';
    ctx.font = '24px "Plus Jakarta Sans", sans-serif';
    wrapCanvasText(ctx, data.subtitle, 76, afterTitleY + 18, w - 420, 34, 2);

    // Highlight stat card on right
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath();
    ctx.roundRect(w - 320, 128, 244, 190, 22);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.stroke();

    ctx.fillStyle = '#a7f3d0';
    ctx.font = 'bold 20px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(data.primaryLabel.toUpperCase(), w - 198, 178);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 62px "IBM Plex Mono", monospace';
    ctx.fillText(data.primaryStat, w - 198, 255);
    ctx.textAlign = 'left';

    // Bottom metrics strip
    const statCount = Math.max(1, data.stats.length);
    const colW = (w - 152) / statCount;
    data.stats.slice(0, 4).forEach((s, idx) => {
      const sx = 76 + idx * colW;
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      ctx.beginPath();
      ctx.roundRect(sx, 368, colW - 18, 110, 16);
      ctx.fill();

      ctx.fillStyle = 'rgba(226,232,240,0.78)';
      ctx.font = '18px "IBM Plex Mono", monospace';
      ctx.fillText(s.label.toUpperCase(), sx + 22, 408);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 34px "IBM Plex Mono", monospace';
      ctx.fillText(s.value, sx + 22, 454);
    });

    // Footer URL
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.font = '20px "IBM Plex Mono", monospace';
    ctx.fillText('taiyaridesk.in  •  Learn • Prepare • Succeed', 76, 534);
  }, [open, data]);

  if (!open || !data) return null;

  const handleDownload = () => {
    if (!canvasRef.current) return;
    const link = document.createElement('a');
    link.download = `taiyaridesk-${data.kind}-card.png`;
    link.href = canvasRef.current.toDataURL('image/png');
    link.click();
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(`${data.shareText}\n${data.shareUrl}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const waUrl = `https://wa.me/?text=${encodeURIComponent(`${data.shareText}\n${data.shareUrl}`)}`;
  const tgUrl = `https://t.me/share/url?url=${encodeURIComponent(data.shareUrl)}&text=${encodeURIComponent(data.shareText)}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
      <div className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
          <h3 className="font-display text-lg font-bold text-slate-900 inline-flex items-center gap-2">
            <Share2 className="w-4 h-4 text-blue-700" />
            {locale === 'hi' ? 'शेयर कार्ड डाउनलोड या साझा करें' : 'Shareable Social Card'}
          </h3>
          <button
            type="button"
            aria-label="Close share card"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <canvas
            ref={canvasRef}
            className="w-full h-auto rounded-xl border border-slate-200 shadow-sm block"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
              >
                WhatsApp
              </a>
              <a
                href={tgUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg bg-sky-600 text-white hover:bg-sky-700"
              >
                Telegram
              </a>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 cursor-pointer"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                {copied ? (locale === 'hi' ? 'कॉपी हुआ!' : 'Copied!') : locale === 'hi' ? 'लिंक कॉपी' : 'Copy Link'}
              </button>
            </div>
            <button
              type="button"
              onClick={handleDownload}
              style={{ backgroundColor: 'var(--brand-primary)' }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg text-white hover:opacity-95 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              {locale === 'hi' ? 'PNG डाउनलोड करें' : 'Download PNG'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
