import { Download, WifiOff, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Locale } from '../types';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const handleInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return { isInstallable: Boolean(deferredPrompt), isInstalled, isIOS, install };
}

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  useEffect(() => {
    const up = () => setIsOnline(true);
    const down = () => setIsOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  return isOnline;
}

export function PWAInstallButton({ locale, compact = false }: { locale: Locale; compact?: boolean }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`inline-flex items-center justify-center gap-1.5 font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
          compact
            ? 'px-2.5 py-1.5 text-xs bg-white/14 border border-white/25 text-white hover:bg-white/22'
            : 'px-3.5 py-2 text-xs bg-emerald-600 text-white hover:bg-emerald-700 shadow-xs'
        }`}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>{locale === 'hi' ? 'ऐप इंस्टॉल करें' : 'Install App'}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center justify-center gap-1.5 font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
            compact
              ? 'px-2.5 py-1.5 text-xs bg-white/14 border border-white/25 text-white hover:bg-white/22'
              : 'px-3 py-1.5 text-xs border border-slate-300 text-slate-700 bg-white hover:bg-slate-50'
          }`}
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>{locale === 'hi' ? 'iPhone पर इंस्टॉल' : 'Install App'}</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
            <div className="w-full max-w-sm bg-white rounded-2xl p-6 shadow-xl border border-slate-200 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <h3 className="font-display text-lg font-bold text-slate-900">
                  {locale === 'hi' ? 'iPhone / iPad पर इंस्टॉल करें' : 'Install on iPhone / iPad'}
                </h3>
                <button
                  type="button"
                  aria-label="Close"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-sm text-slate-600 leading-relaxed no-justify">
                {locale === 'hi'
                  ? '1. Safari में नीचे Share बटन दबाएँ।\n2. नीचे स्क्रॉल करके "Add to Home Screen" चुनें।'
                  : '1. Tap the Share button in the Safari toolbar.\n2. Scroll down and tap "Add to Home Screen".'}
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full py-2 text-sm font-semibold rounded-lg bg-slate-100 text-slate-800 hover:bg-slate-200 cursor-pointer"
              >
                {locale === 'hi' ? 'बंद करें' : 'Got it'}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}

export function OfflineIndicator({ locale }: { locale: Locale }) {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 z-50 inline-flex items-center gap-2 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>
        {locale === 'hi'
          ? 'ऑफ़लाइन मोड — सहेजे गए ब्रीफ व फ्लैशकार्ड उपलब्ध हैं'
          : 'Offline Mode — Cached briefs & flashcards available'}
      </span>
    </div>
  );
}
