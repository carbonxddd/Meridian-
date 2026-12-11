import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GUIDE_CHAPTERS,
  GUIDE_DURATION_MS,
  advanceGuideProgress,
  cubicBezierPoint,
  easeInOutCubic,
  formatGuideTime,
  getChapterAtProgress,
  getChapterLocalProgress,
  isGuideComplete,
  segmentProgress,
} from './guideChoreography';

test('guide chapters partition the 60-second [0, 1] timeline cleanly across all 6 acts without gaps', () => {
  assert.equal(GUIDE_DURATION_MS, 60000);
  assert.equal(GUIDE_CHAPTERS.length, 6);
  assert.equal(GUIDE_CHAPTERS[0].start, 0);
  assert.equal(GUIDE_CHAPTERS[GUIDE_CHAPTERS.length - 1].end, 1);

  for (let i = 0; i < GUIDE_CHAPTERS.length; i++) {
    assert.ok(GUIDE_CHAPTERS[i].steps.length >= 2, 'Each chapter should explain clear actionable steps');
    assert.ok(GUIDE_CHAPTERS[i].shortLabel.length > 0, 'Each chapter should have a concise button label');
    if (i > 0) {
      assert.equal(
        GUIDE_CHAPTERS[i].start,
        GUIDE_CHAPTERS[i - 1].end,
        `Chapter ${i} must start exactly where chapter ${i - 1} ends`
      );
    }
  }
});

test('getChapterAtProgress and local progress advance smoothly across all 6 chapters', () => {
  assert.equal(getChapterAtProgress(0).id, 'drop-home');
  assert.equal(getChapterAtProgress(0.24).id, 'explore-map');
  assert.equal(getChapterAtProgress(0.42).id, 'trace-inspect');
  assert.equal(getChapterAtProgress(0.60).id, 'safe-test-undo');
  assert.equal(getChapterAtProgress(0.76).id, 'report-ask');
  assert.equal(getChapterAtProgress(0.92).id, 'lab-export');
  assert.equal(getChapterAtProgress(1).id, 'lab-export');

  assert.equal(getChapterLocalProgress(0), 0);
  assert.equal(getChapterLocalProgress(1), 1);
  assert.ok(segmentProgress(0.255, 0.17, 0.34) > 0.45 && segmentProgress(0.255, 0.17, 0.34) < 0.55);
});

test('formatGuideTime formats milliseconds cleanly into m:ss clock strings', () => {
  assert.equal(formatGuideTime(0), '0:00');
  assert.equal(formatGuideTime(9000), '0:09');
  assert.equal(formatGuideTime(34000), '0:34');
  assert.equal(formatGuideTime(60000), '1:00');
  assert.equal(formatGuideTime(-500), '0:00');
});

test('advanceGuideProgress moves smoothly at 1x and 1.5x speed and completes cleanly at 1.0', () => {
  let progress = 0;
  let completed = false;
  let frames = 0;

  while (!completed && frames < 5000) {
    const res = advanceGuideProgress(progress, 16, GUIDE_DURATION_MS, 1);
    assert.ok(res.nextProgress > progress || res.completed);
    progress = res.nextProgress;
    completed = res.completed;
    frames += 1;
  }

  assert.equal(completed, true);
  assert.equal(progress, 1);
  assert.equal(isGuideComplete(progress), true);
  assert.equal(isGuideComplete(0.95), false);

  const fastStep = advanceGuideProgress(0.1, 100, GUIDE_DURATION_MS, 1.5);
  const normalStep = advanceGuideProgress(0.1, 100, GUIDE_DURATION_MS, 1);
  assert.ok(fastStep.nextProgress > normalStep.nextProgress);
});

test('cubicBezierPoint and easeInOutCubic produce continuous bounded coordinates', () => {
  const start = { x: 100, y: 200 };
  const c1 = { x: 160, y: 80 };
  const c2 = { x: 260, y: 320 };
  const end = { x: 340, y: 180 };

  assert.deepEqual(cubicBezierPoint(0, start, c1, c2, end), start);
  assert.deepEqual(cubicBezierPoint(1, start, c1, c2, end), end);

  const mid = cubicBezierPoint(0.5, start, c1, c2, end);
  assert.ok(mid.x > 100 && mid.x < 340);
  assert.equal(easeInOutCubic(0), 0);
  assert.equal(easeInOutCubic(0.5), 0.5);
  assert.equal(easeInOutCubic(1), 1);
});
