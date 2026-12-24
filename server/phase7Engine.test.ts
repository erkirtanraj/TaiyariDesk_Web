import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeInstructorShareSplit,
  computeRankPrediction,
  computeXpAndBadges,
  getBattlePhase,
  sanitizeCsvCell,
} from './phase7Engine.ts';

test('getBattlePhase classifies upcoming, live, and ended windows accurately', () => {
  const now = Date.parse('2026-12-24T10:00:00Z');
  const upcoming = getBattlePhase('2026-12-24T11:00:00Z', '2026-12-24T12:00:00Z', now);
  assert.equal(upcoming.phase, 'upcoming');
  assert.equal(upcoming.secondsUntilStart, 3600);

  const live = getBattlePhase('2026-12-24T09:30:00Z', '2026-12-24T10:30:00Z', now);
  assert.equal(live.phase, 'live');
  assert.equal(live.secondsUntilEnd, 1800);

  const ended = getBattlePhase('2026-12-24T07:00:00Z', '2026-12-24T08:00:00Z', now);
  assert.equal(ended.phase, 'ended');
  assert.equal(ended.secondsUntilEnd, 0);

  const atEndBoundary = getBattlePhase('2026-12-24T09:00:00Z', '2026-12-24T10:00:00Z', now);
  assert.equal(atEndBoundary.phase, 'ended');
});

test('computeRankPrediction returns monotonic curve and blends real score distribution', () => {
  const predLow = computeRankPrediction({
    score: 20,
    maxMarks: 100,
    actualScores: [10, 30, 50, 70, 90],
    totalParticipants: 1000,
    difficulty: 'Medium',
  });
  const predHigh = computeRankPrediction({
    score: 90,
    maxMarks: 100,
    actualScores: [10, 30, 50, 70, 90],
    totalParticipants: 1000,
    difficulty: 'Medium',
  });
  assert.ok(predHigh.percentile > predLow.percentile);
  assert.ok(predHigh.estimatedAir < predLow.estimatedAir);
  assert.equal(predHigh.curve.length, 11);
  assert.ok(predHigh.curve[10].percentile >= predHigh.curve[0].percentile);
});

test('computeXpAndBadges calculates deterministic XP, level, and earned badges', () => {
  const summary = computeXpAndBadges({
    attempts: 4,
    passedAttempts: 3,
    bestAccuracy: 86,
    battlesJoined: 2,
    streakDays: 8,
    doubtsAnswered: 4,
    verifiedAnswers: 1,
    flashcardsReviewed: 25,
  });
  // 4*50 + 3*35 + 2*100 + 8*20 + 4*25 + 1*50 + 25*5 = 200+105+200+160+100+50+125 = 940
  assert.equal(summary.totalXp, 940);
  assert.equal(summary.level, 4);
  const earnedIds = summary.badges.filter((b) => b.earned).map((b) => b.id);
  assert.ok(earnedIds.includes('first_victory'));
  assert.ok(earnedIds.includes('battle_veteran'));
  assert.ok(earnedIds.includes('streak_7'));
  assert.ok(earnedIds.includes('accuracy_ace'));
  assert.ok(earnedIds.includes('community_mentor'));
  assert.ok(earnedIds.includes('flashcard_sprinter'));
  assert.ok(!earnedIds.includes('rising_star'));
});

test('computeInstructorShareSplit computes integer-paise split with refunds and clamping', () => {
  const split = computeInstructorShareSplit({
    grossPaise: 100000,
    refundedPaise: 20000,
    sharePercent: 60,
  });
  assert.equal(split.netRevenuePaise, 80000);
  assert.equal(split.instructorSharePaise, 48000);
  assert.equal(split.platformFeePaise, 32000);
  assert.equal(split.instructorSharePaise + split.platformFeePaise, split.netRevenuePaise);

  const clamped = computeInstructorShareSplit({
    grossPaise: 50000,
    refundedPaise: 99999,
    sharePercent: 150,
  });
  assert.equal(clamped.netRevenuePaise, 0);
  assert.equal(clamped.sharePercent, 90);
});

test('sanitizeCsvCell prevents spreadsheet formula injection and escapes quotes', () => {
  assert.equal(sanitizeCsvCell('=SUM(A1:A2)'), `"'=SUM(A1:A2)"`);
  assert.equal(sanitizeCsvCell('+cmd|calc'), `"'+cmd|calc"`);
  assert.equal(sanitizeCsvCell('-10+2'), `"'-10+2"`);
  assert.equal(sanitizeCsvCell('@RISK'), `"'@RISK"`);
  assert.equal(sanitizeCsvCell('He said "Hi"'), `"He said ""Hi"""`);
});
