import { Bell, BellRing, Calendar, Clock, ExternalLink } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';
import { pickLocale } from '../lib/i18n';
import type { Locale } from '../types';

interface CalendarLiveClass {
  id: number;
  course_id: number;
  title_en: string;
  title_hi: string;
  instructor_name: string;
  scheduled_date: string;
  start_time: string;
  end_time: string;
  meeting_url: string;
  status: string;
  course_title_en: string;
  course_title_hi: string;
  is_enrolled: number;
  has_reminder: number;
}

export function LiveCalendarPanel({ locale }: { locale: Locale }) {
  const [classes, setClasses] = useState<CalendarLiveClass[]>([]);
  const [reminderCount, setReminderCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ classes: CalendarLiveClass[]; reminderCount: number }>('/api/student/live-calendar');
      setClasses(res.classes || []);
      setReminderCount(res.reminderCount || 0);
    } catch {
      setClasses([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const toggleReminder = async (item: CalendarLiveClass) => {
    if (item.has_reminder) {
      await apiRequest(`/api/student/live-classes/${item.id}/reminder`, { method: 'DELETE' });
    } else {
      await apiRequest(`/api/student/live-classes/${item.id}/reminder`, {
        method: 'POST',
        body: { remind_minutes_before: 15 },
      });
    }
    load();
  };

  // Group by scheduled_date
  const grouped = new Map<string, CalendarLiveClass[]>();
  for (const c of classes) {
    const arr = grouped.get(c.scheduled_date) || [];
    arr.push(c);
    grouped.set(c.scheduled_date, arr);
  }

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-base font-bold text-slate-900 inline-flex items-center gap-2">
          <Calendar className="w-4 h-4 text-blue-700" />
          {locale === 'hi' ? 'लाइव क्लास कैलेंडर' : 'Live Class Calendar'}
        </h2>
        <span className="inline-flex items-center gap-1 text-xs font-mono font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-md">
          <BellRing className="w-3.5 h-3.5" />
          {reminderCount} {locale === 'hi' ? 'रिमाइंडर सक्रिय' : 'Reminders Active'}
        </span>
      </div>

      {loading ? (
        <div className="h-32 rounded-lg bg-slate-100 animate-pulse" />
      ) : grouped.size === 0 ? (
        <p className="text-sm text-slate-500 py-4 no-justify">
          {locale === 'hi' ? 'कोई आगामी लाइव क्लास निर्धारित नहीं है।' : 'No live classes scheduled right now.'}
        </p>
      ) : (
        <div className="space-y-4">
          {Array.from(grouped.entries()).map(([date, list]) => (
            <div key={date} className="space-y-2">
              <p className="text-xs font-mono font-bold text-slate-500 border-b border-slate-100 pb-1">{date}</p>
              <div className="divide-y divide-slate-100">
                {list.map((c) => (
                  <div key={c.id} className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 no-justify">
                        {pickLocale(locale, c.title_en, c.title_hi)}
                      </p>
                      <p className="text-slate-500 font-mono inline-flex items-center gap-1.5 mt-0.5">
                        <Clock className="w-3 h-3" />
                        {c.start_time} – {c.end_time} · {pickLocale(locale, c.course_title_en, c.course_title_hi)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => toggleReminder(c)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold rounded-lg border cursor-pointer ${
                          c.has_reminder
                            ? 'bg-amber-50 border-amber-300 text-amber-900'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {c.has_reminder ? <BellRing className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
                        {c.has_reminder ? (locale === 'hi' ? 'सेट' : 'Reminded') : locale === 'hi' ? 'रिमाइंडर' : 'Remind Me'}
                      </button>
                      {c.is_enrolled ? (
                        <a
                          href={c.meeting_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800"
                        >
                          {locale === 'hi' ? 'जॉइन' : 'Join'}
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
