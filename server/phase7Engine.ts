export type BattlePhase = 'upcoming' | 'live' | 'ended';

export interface RankCurvePoint {
  score: number;
  percent: number;
  percentile: number;
  estimatedRank: number;
}

export interface RankPredictionResult {
  score: number;
  maxMarks: number;
  scorePercent: number;
  percentile: number;
  estimatedAir: number;
  estimatedStateRank: number;
  totalParticipants: number;
  bandLabel: 'Top 5%' | 'Top 15%' | 'Top 30%' | 'Competitive' | 'Needs Focus';
  curve: RankCurvePoint[];
}

export interface XpBadge {
  id: string;
  title_en: string;
  title_hi: string;
  desc_en: string;
  desc_hi: string;
  icon: 'trophy' | 'flame' | 'target' | 'swords' | 'message' | 'layers' | 'award';
  earned: boolean;
  progress: number;
  target: number;
}

export interface XpSummary {
  totalXp: number;
  level: number;
  currentLevelFloorXp: number;
  nextLevelXp: number;
  progressPercent: number;
  breakdown: {
    testsXp: number;
    battlesXp: number;
    streakXp: number;
    doubtsXp: number;
    flashcardsXp: number;
  };
  badges: XpBadge[];
}

export interface InstructorShareSplit {
  grossPaise: number;
  refundedPaise: number;
  netRevenuePaise: number;
  sharePercent: number;
  instructorSharePaise: number;
  platformFeePaise: number;
}

/**
 * Determine whether a scheduled live mock battle is upcoming, currently live, or ended.
 */
export function getBattlePhase(
  startsAtIso: string | null | undefined,
  endsAtIso: string | null | undefined,
  nowMs: number = Date.now()
): { phase: BattlePhase; secondsUntilStart: number; secondsUntilEnd: number } {
  const startMs = startsAtIso ? Date.parse(startsAtIso.includes('T') || startsAtIso.endsWith('Z') ? startsAtIso : `${startsAtIso.replace(' ', 'T')}Z`) : NaN;
  const endMs = endsAtIso ? Date.parse(endsAtIso.includes('T') || endsAtIso.endsWith('Z') ? endsAtIso : `${endsAtIso.replace(' ', 'T')}Z`) : NaN;

  if (!Number.isFinite(startMs) && !Number.isFinite(endMs)) {
    return { phase: 'live', secondsUntilStart: 0, secondsUntilEnd: 3600 };
  }
  if (Number.isFinite(startMs) && nowMs < startMs) {
    return {
      phase: 'upcoming',
      secondsUntilStart: Math.max(0, Math.floor((startMs - nowMs) / 1000)),
      secondsUntilEnd: Number.isFinite(endMs) ? Math.max(0, Math.floor((endMs - nowMs) / 1000)) : 0,
    };
  }
  if (Number.isFinite(endMs) && nowMs >= endMs) {
    return { phase: 'ended', secondsUntilStart: 0, secondsUntilEnd: 0 };
  }
  return {
    phase: 'live',
    secondsUntilStart: 0,
    secondsUntilEnd: Number.isFinite(endMs) ? Math.max(0, Math.floor((endMs - nowMs) / 1000)) : 3600,
  };
}

/**
 * Smooth logistic approximation of Indian competitive exam percentile when sample size is small,
 * blended smoothly with real student score distribution as attempts grow.
 */
function calibratedPercentileFromRatio(ratio: number, difficulty: string): number {
  const clamped = Math.max(0, Math.min(1, ratio));
  const midpoint = difficulty === 'Hard' ? 0.50 : difficulty === 'Easy' ? 0.68 : 0.58;
  const steepness = 6.2;
  const raw = 1 / (1 + Math.exp(-steepness * (clamped - midpoint)));
  // Normalize [0..1] slightly so 0% score ~1%ile and 100% score ~99.8%ile
  const pct = 1 + raw * 98.8;
  return Number(Math.max(0.5, Math.min(99.9, pct)).toFixed(1));
}

export function computeRankPrediction(params: {
  score: number;
  maxMarks: number;
  actualScores?: number[];
  totalParticipants?: number;
  difficulty?: string;
}): RankPredictionResult {
  const maxMarks = Math.max(1, Number(params.maxMarks) || 100);
  const clampedScore = Math.max(0, Math.min(maxMarks, Number(params.score) || 0));
  const difficulty = String(params.difficulty || 'Medium');
  const actual = (params.actualScores || []).filter((s) => Number.isFinite(s) && s >= 0);
  const totalParticipants = Math.max(
    actual.length,
    Math.round(Number(params.totalParticipants) || 0),
    100
  );

  const percentileAt = (val: number): number => {
    const calibrated = calibratedPercentileFromRatio(val / maxMarks, difficulty);
    if (actual.length === 0) return calibrated;
    const atOrBelow = actual.filter((s) => s <= val).length;
    const empirical = (atOrBelow / actual.length) * 100;
    // Blend empirical distribution smoothly with calibrated curve (full weight by 25 attempts)
    const empWeight = Math.min(0.85, actual.length / 25);
    const blended = empirical * empWeight + calibrated * (1 - empWeight);
    return Number(Math.max(0.5, Math.min(99.9, blended)).toFixed(1));
  };

  const percentile = percentileAt(clampedScore);
  const estimatedAir = Math.max(1, Math.round(((100 - percentile) / 100) * totalParticipants) + (percentile >= 99.5 ? 0 : 1));
  const estimatedStateRank = Math.max(1, Math.ceil(estimatedAir * 0.14));
  const scorePercent = Number(((clampedScore / maxMarks) * 100).toFixed(1));

  let bandLabel: RankPredictionResult['bandLabel'] = 'Needs Focus';
  if (percentile >= 95) bandLabel = 'Top 5%';
  else if (percentile >= 85) bandLabel = 'Top 15%';
  else if (percentile >= 70) bandLabel = 'Top 30%';
  else if (percentile >= 45) bandLabel = 'Competitive';

  const curve: RankCurvePoint[] = [];
  for (let i = 0; i <= 10; i++) {
    const ptScore = Number(((maxMarks * i) / 10).toFixed(1));
    const ptPct = percentileAt(ptScore);
    const ptRank = Math.max(1, Math.round(((100 - ptPct) / 100) * totalParticipants) + (ptPct >= 99.5 ? 0 : 1));
    curve.push({
      score: ptScore,
      percent: i * 10,
      percentile: ptPct,
      estimatedRank: ptRank,
    });
  }

  return {
    score: Number(clampedScore.toFixed(1)),
    maxMarks,
    scorePercent,
    percentile,
    estimatedAir,
    estimatedStateRank,
    totalParticipants,
    bandLabel,
    curve,
  };
}

/**
 * Deterministic student XP, level, and milestone badge calculation.
 */
export function computeXpAndBadges(input: {
  attempts: number;
  passedAttempts: number;
  bestAccuracy: number;
  battlesJoined: number;
  streakDays: number;
  doubtsAnswered: number;
  verifiedAnswers: number;
  flashcardsReviewed: number;
}): XpSummary {
  const testsXp = Math.max(0, input.attempts) * 50 + Math.max(0, input.passedAttempts) * 35;
  const battlesXp = Math.max(0, input.battlesJoined) * 100;
  const streakXp = Math.max(0, input.streakDays) * 20;
  const doubtsXp = Math.max(0, input.doubtsAnswered) * 25 + Math.max(0, input.verifiedAnswers) * 50;
  const flashcardsXp = Math.max(0, input.flashcardsReviewed) * 5;

  const totalXp = testsXp + battlesXp + streakXp + doubtsXp + flashcardsXp;
  const xpPerLevel = 250;
  const level = Math.min(50, Math.floor(totalXp / xpPerLevel) + 1);
  const currentLevelFloorXp = (level - 1) * xpPerLevel;
  const nextLevelXp = level * xpPerLevel;
  const progressPercent = Math.min(100, Math.round(((totalXp - currentLevelFloorXp) / xpPerLevel) * 100));

  const badges: XpBadge[] = [
    {
      id: 'first_victory',
      title_en: 'First Mock Cleared',
      title_hi: 'पहला मॉक पास',
      desc_en: 'Pass your first CBT mock exam.',
      desc_hi: 'अपना पहला सीबीटी मॉक टेस्ट उत्तीर्ण करें।',
      icon: 'trophy',
      earned: input.passedAttempts >= 1,
      progress: Math.min(1, input.passedAttempts),
      target: 1,
    },
    {
      id: 'battle_veteran',
      title_en: 'Arena Challenger',
      title_hi: 'अरीना चैलेंजर',
      desc_en: 'Participate in 2 live mock battles.',
      desc_hi: '2 लाइव मॉक बैटल में भाग लें।',
      icon: 'swords',
      earned: input.battlesJoined >= 2,
      progress: Math.min(2, input.battlesJoined),
      target: 2,
    },
    {
      id: 'streak_7',
      title_en: '7-Day Discipline',
      title_hi: '7-दिन अनुशासन',
      desc_en: 'Maintain a 7-day study streak.',
      desc_hi: 'लगातार 7 दिन अध्ययन स्ट्रीक बनाए रखें।',
      icon: 'flame',
      earned: input.streakDays >= 7,
      progress: Math.min(7, input.streakDays),
      target: 7,
    },
    {
      id: 'accuracy_ace',
      title_en: 'Accuracy Ace',
      title_hi: 'सटीकता विशेषज्ञ',
      desc_en: 'Achieve 80%+ accuracy in a test.',
      desc_hi: 'किसी टेस्ट में 80%+ सटीकता प्राप्त करें।',
      icon: 'target',
      earned: input.bestAccuracy >= 80,
      progress: Math.min(80, Math.round(input.bestAccuracy)),
      target: 80,
    },
    {
      id: 'community_mentor',
      title_en: 'Peer Mentor',
      title_hi: 'समुदाय मार्गदर्शक',
      desc_en: 'Help peers with 3 doubt answers.',
      desc_hi: 'डाउट फ़ोरम में 3 उत्तर देकर मदद करें।',
      icon: 'message',
      earned: input.doubtsAnswered >= 3,
      progress: Math.min(3, input.doubtsAnswered),
      target: 3,
    },
    {
      id: 'flashcard_sprinter',
      title_en: 'Recall Sprinter',
      title_hi: 'मेमोरी स्प्रिंटर',
      desc_en: 'Review 20 spaced-repetition flashcards.',
      desc_hi: '20 फ्लैशकार्ड का अभ्यास पूरा करें।',
      icon: 'layers',
      earned: input.flashcardsReviewed >= 20,
      progress: Math.min(20, input.flashcardsReviewed),
      target: 20,
    },
    {
      id: 'rising_star',
      title_en: 'Level 5 Achiever',
      title_hi: 'लेवल 5 विजेता',
      desc_en: 'Reach Level 5 (1,000+ XP).',
      desc_hi: 'लेवल 5 (1,000+ XP) तक पहुँचें।',
      icon: 'award',
      earned: level >= 5,
      progress: Math.min(1000, totalXp),
      target: 1000,
    },
  ];

  return {
    totalXp,
    level,
    currentLevelFloorXp,
    nextLevelXp,
    progressPercent,
    breakdown: { testsXp, battlesXp, streakXp, doubtsXp, flashcardsXp },
    badges,
  };
}

/**
 * Compute exact integer-paise revenue share split between instructor and platform.
 */
export function computeInstructorShareSplit(params: {
  grossPaise: number;
  refundedPaise?: number;
  sharePercent: number;
}): InstructorShareSplit {
  const grossPaise = Math.max(0, Math.round(Number(params.grossPaise) || 0));
  const refundedPaise = Math.max(0, Math.min(grossPaise, Math.round(Number(params.refundedPaise) || 0)));
  const netRevenuePaise = grossPaise - refundedPaise;
  const sharePercent = Math.max(0, Math.min(90, Math.round(Number(params.sharePercent) || 0)));
  const instructorSharePaise = Math.floor((netRevenuePaise * sharePercent) / 100);
  const platformFeePaise = netRevenuePaise - instructorSharePaise;
  return {
    grossPaise,
    refundedPaise,
    netRevenuePaise,
    sharePercent,
    instructorSharePaise,
    platformFeePaise,
  };
}

/**
 * Neutralize spreadsheet formula injection (=, +, -, @, tab, CR) and quote safely for RFC-4180 CSV.
 */
export function sanitizeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  const trimmed = raw.replace(/\r\n/g, '\n');
  const needsPrefix = /^[=+\-@\t\r]/.test(trimmed);
  const safe = needsPrefix ? `'${trimmed}` : trimmed;
  return `"${safe.replace(/"/g, '""')}"`;
}
