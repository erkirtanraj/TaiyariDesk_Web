import { Download, Layers, MessageSquare, Sparkles, Target, Trophy, X } from 'lucide-react';
import { useState } from 'react';
import type { Locale } from '../types';
import type { AppView } from './Navbar';
import { usePWAInstall } from './PwaControls';

interface QuickStudyWidgetProps {
  locale: Locale;
  currentView: AppView;
  onNavigate: (view: AppView) => void;
}

export function QuickStudyWidget({ locale, currentView, onNavigate }: QuickStudyWidgetProps) {
  const [open, setOpen] = useState(false);
  const { isInstallable, isInstalled, install } = usePWAInstall();

  // Hide inside distraction-free CBT exam runner and admin console
  if (currentView.type === 'cbt' || currentView.type === 'admin') return null;

  const actions: Array<{
    label: string;
    sub: string;
    icon: typeof MessageSquare;
    color: string;
    onClick: () => void;
  }> = [
    {
      label: locale === 'hi' ? 'एग्ज़ाम अरीना व लाइव रैंक' : 'Exam Arena & Live Battles',
      sub: locale === 'hi' ? 'रैंक प्रेडिक्टर और लीडरबोर्ड' : 'All-India mock battles & XP',
      icon: Trophy,
      color: 'bg-rose-50 text-rose-700',
      onClick: () => {
        setOpen(false);
        onNavigate({ type: 'arena' });
      },
    },
    {
      label: locale === 'hi' ? 'डाउट फ़ोरम और समुदाय' : 'Doubt Forum & Community',
      sub: locale === 'hi' ? 'प्रश्न पूछें व सत्यापित उत्तर पाएँ' : 'Ask doubts & verified solutions',
      icon: MessageSquare,
      color: 'bg-blue-50 text-blue-700',
      onClick: () => {
        setOpen(false);
        onNavigate({ type: 'doubts' });
      },
    },
    {
      label: locale === 'hi' ? 'फ्लैशकार्ड रिविज़न' : 'Daily Flashcards (SM-2)',
      sub: locale === 'hi' ? 'सूत्र व अनुच्छेद याद करें' : 'Spaced-repetition recall',
      icon: Layers,
      color: 'bg-emerald-50 text-emerald-700',
      onClick: () => {
        setOpen(false);
        onNavigate({ type: 'flashcards' });
      },
    },
    {
      label: locale === 'hi' ? 'कमज़ोर विषय CBT ड्रिल' : 'Weak-Topic CBT Drill',
      sub: locale === 'hi' ? 'तुरंत समयबद्ध अभ्यास बनाएँ' : 'Custom timed mock builder',
      icon: Target,
      color: 'bg-amber-50 text-amber-700',
      onClick: () => {
        setOpen(false);
        onNavigate({ type: 'drill-builder' });
      },
    },
    {
      label: locale === 'hi' ? 'AI करेंट अफेयर्स क्विज़' : 'AI Current Affairs Quiz',
      sub: locale === 'hi' ? 'हिन्दी व अंग्रेज़ी व्याख्या' : 'Instant bilingual explanations',
      icon: Sparkles,
      color: 'bg-indigo-50 text-indigo-700',
      onClick: () => {
        setOpen(false);
        onNavigate({ type: 'current-affairs' });
      },
    },
  ];

  return (
    <div className="fixed bottom-5 right-5 z-40 flex flex-col items-end gap-2.5">
      {open && (
        <div
          role="dialog"
          aria-label="Quick Study Hub"
          className="w-72 bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden page-enter-animate"
        >
          <div className="rgb-accent-bar" aria-hidden="true" />
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
            <p className="text-xs font-mono uppercase tracking-wider font-bold text-slate-700">
              {locale === 'hi' ? 'त्वरित अध्ययन हब' : 'Quick Study Hub'}
            </p>
            <button
              type="button"
              aria-label="Close quick study menu"
              onClick={() => setOpen(false)}
              className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-2 space-y-1">
            {actions.map((act) => {
              const Icon = act.icon;
              return (
                <button
                  key={act.label}
                  type="button"
                  onClick={act.onClick}
                  className="w-full p-2.5 rounded-xl flex items-center gap-3 text-left hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <span className={`w-9 h-9 rounded-lg inline-flex items-center justify-center shrink-0 ${act.color}`}>
                    <Icon className="w-4 h-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-xs font-bold text-slate-900 truncate">{act.label}</span>
                    <span className="block text-[11px] text-slate-500 truncate">{act.sub}</span>
                  </span>
                </button>
              );
            })}

            {!isInstalled && isInstallable && (
              <button
                type="button"
                onClick={async () => {
                  await install();
                  setOpen(false);
                }}
                className="w-full mt-1 p-2.5 rounded-xl flex items-center justify-center gap-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                {locale === 'hi' ? 'ऑफ़लाइन ऐप इंस्टॉल करें' : 'Install Offline App'}
              </button>
            )}
          </div>
        </div>
      )}

      <button
        type="button"
        aria-expanded={open}
        aria-label={locale === 'hi' ? 'त्वरित अध्ययन हब खोलें' : 'Open Quick Study Hub'}
        onClick={() => setOpen((p) => !p)}
        style={{ backgroundColor: 'var(--brand-primary)' }}
        className="inline-flex items-center gap-2 px-4 py-3 rounded-full text-white text-xs sm:text-sm font-semibold shadow-xl hover:opacity-95 transition-all cursor-pointer"
      >
        {open ? <X className="w-4 h-4" /> : <Sparkles className="w-4 h-4" />}
        <span className="hidden sm:inline">{locale === 'hi' ? 'त्वरित अध्ययन' : 'Study Hub'}</span>
      </button>
    </div>
  );
}
