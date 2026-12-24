import { Plus, Swords, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../lib/api';

interface AdminBattleRow {
  id: number;
  title_en: string;
  test_title_en: string;
  exam_name_en: string | null;
  access_tier: string;
  difficulty: string;
  prize_xp: number;
  starts_at: string;
  ends_at: string;
  registered_count: number;
}

interface AdminArenaSchedulerProps {
  onFeedback: (type: 'ok' | 'err', text: string) => void;
}

export function AdminArenaScheduler({ onFeedback }: AdminArenaSchedulerProps) {
  const [battles, setBattles] = useState<AdminBattleRow[]>([]);
  const [tests, setTests] = useState<Array<{ id: number; title_en: string }>>([]);
  const [testId, setTestId] = useState('');
  const [titleEn, setTitleEn] = useState('');
  const [titleHi, setTitleHi] = useState('');
  const [accessTier, setAccessTier] = useState<'free_weekly' | 'paid_series'>('free_weekly');
  const [difficulty, setDifficulty] = useState('Medium');
  const [prizeXp, setPrizeXp] = useState('150');
  const [startsAt, setStartsAt] = useState(() => new Date(Date.now() + 3600_000).toISOString().slice(0, 16));
  const [endsAt, setEndsAt] = useState(() => new Date(Date.now() + 48 * 3600_000).toISOString().slice(0, 16));
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<{ battles: AdminBattleRow[]; tests: Array<{ id: number; title_en: string }> }>(
        '/api/admin/arena/battles'
      );
      setBattles(res.battles || []);
      setTests(res.tests || []);
      if (!testId && res.tests?.[0]) setTestId(String(res.tests[0].id));
    } catch (err) {
      onFeedback('err', err instanceof Error ? err.message : 'Unable to load Arena schedule.');
    }
  }, [testId, onFeedback]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!testId || titleEn.trim().length < 3) return;
    setSaving(true);
    try {
      await apiRequest('/api/admin/arena/battles', {
        method: 'POST',
        body: {
          test_id: Number(testId),
          title_en: titleEn.trim(),
          title_hi: titleHi.trim() || titleEn.trim(),
          access_tier: accessTier,
          difficulty,
          prize_xp: Number(prizeXp) || 150,
          starts_at: startsAt,
          ends_at: endsAt,
          is_featured: true,
        },
      });
      setTitleEn('');
      setTitleHi('');
      onFeedback('ok', 'Live mock battle scheduled in Exam Arena.');
      await load();
    } catch (err) {
      onFeedback('err', err instanceof Error ? err.message : 'Could not schedule live battle.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiRequest(`/api/admin/arena/battles/${id}`, { method: 'DELETE' });
      onFeedback('ok', 'Live battle removed.');
      await load();
    } catch (err) {
      onFeedback('err', err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
      <div>
        <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
          <Swords className="w-4 h-4 text-blue-700" />
          Exam Arena Live Mock Battle Scheduler
        </h3>
        <p className="text-xs text-slate-500 mt-0.5">
          Schedule free weekly All-India live battles or paid full-series championship rounds linked to published CBT tests.
        </p>
      </div>

      <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <select
          required
          aria-label="Select CBT test"
          value={testId}
          onChange={(e) => setTestId(e.target.value)}
          className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
        >
          {tests.map((t) => (
            <option key={t.id} value={String(t.id)}>
              {t.title_en}
            </option>
          ))}
        </select>
        <input
          required
          value={titleEn}
          onChange={(e) => setTitleEn(e.target.value)}
          placeholder="Battle Title (EN)"
          className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
        />
        <input
          value={titleHi}
          onChange={(e) => setTitleHi(e.target.value)}
          placeholder="Battle Title (HI)"
          className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
        />
        <select
          aria-label="Access tier"
          value={accessTier}
          onChange={(e) => setAccessTier(e.target.value as 'free_weekly' | 'paid_series')}
          className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
        >
          <option value="free_weekly">Free Weekly Event</option>
          <option value="paid_series">Paid Full-Series Only</option>
        </select>
        <select
          aria-label="Battle difficulty"
          value={difficulty}
          onChange={(e) => setDifficulty(e.target.value)}
          className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
        >
          <option value="Easy">Easy</option>
          <option value="Medium">Medium</option>
          <option value="Hard">Hard</option>
        </select>
        <input
          type="number"
          min={50}
          max={1000}
          value={prizeXp}
          onChange={(e) => setPrizeXp(e.target.value)}
          placeholder="XP Prize"
          className="px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
        />
        <input
          type="datetime-local"
          aria-label="Start time"
          value={startsAt}
          onChange={(e) => setStartsAt(e.target.value)}
          className="px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
        />
        <input
          type="datetime-local"
          aria-label="End time"
          value={endsAt}
          onChange={(e) => setEndsAt(e.target.value)}
          className="px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
        />
        <button
          type="submit"
          disabled={saving}
          style={{ backgroundColor: 'var(--brand-primary)' }}
          className="sm:col-span-2 lg:col-span-4 inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold text-white rounded-lg cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          {saving ? 'Scheduling...' : 'Schedule Live Mock Battle'}
        </button>
      </form>

      <div className="divide-y divide-slate-100 text-xs">
        {battles.map((b) => (
          <div key={b.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-semibold text-slate-900">
                {b.title_en}{' '}
                <span className="font-mono text-[10px] uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 ml-1">
                  {b.access_tier === 'free_weekly' ? 'Free Weekly' : 'Paid Series'}
                </span>
              </p>
              <p className="text-slate-500 font-mono">
                Test: {b.test_title_en} · +{b.prize_xp} XP · {b.registered_count} registered · {b.starts_at.slice(0, 16).replace('T', ' ')} UTC
              </p>
            </div>
            <button
              type="button"
              aria-label={`Delete battle ${b.title_en}`}
              onClick={() => handleDelete(b.id)}
              className="p-1.5 text-red-600 hover:text-red-800 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
