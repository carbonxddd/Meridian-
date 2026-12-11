import test from 'node:test';
import assert from 'node:assert/strict';
import { GUIDE_SOUND_CUES, getTriggeredAudioCues } from './guideAudio';

test('guide sound cues are strictly sorted within (0, 1) and include file-drop and cursor-slide cues', () => {
  assert.ok(GUIDE_SOUND_CUES.length >= 24);
  const slideCues = GUIDE_SOUND_CUES.filter((c) => c.type === 'cursor-slide');
  const dropCues = GUIDE_SOUND_CUES.filter((c) => c.type === 'file-drop');
  assert.ok(slideCues.length >= 7, 'Should schedule cursor-slide sound cues across scene transitions');
  assert.equal(dropCues.length, 3, 'Should schedule tactile file-drop cues for Home, Report, and Lab');

  for (let i = 0; i < GUIDE_SOUND_CUES.length; i++) {
    const cue = GUIDE_SOUND_CUES[i];
    assert.ok(cue.at > 0 && cue.at < 1);
    if (i > 0) {
      assert.ok(cue.at > GUIDE_SOUND_CUES[i - 1].at, 'Cues must be strictly ascending');
    }
  }
});

test('getTriggeredAudioCues fires exact file-drop, node-pop, path-trace, rollback, and completion cues', () => {
  const dropHome = getTriggeredAudioCues(0.09, 0.10);
  assert.deepEqual(
    dropHome.map((c) => c.id),
    ['cue-drop-home']
  );

  const node1 = getTriggeredAudioCues(0.18, 0.19);
  assert.deepEqual(
    node1.map((c) => c.id),
    ['cue-node-1']
  );

  const path = getTriggeredAudioCues(0.38, 0.40);
  assert.deepEqual(
    path.map((c) => c.type),
    ['path-trace']
  );

  const rollback = getTriggeredAudioCues(0.64, 0.655);
  assert.deepEqual(
    rollback.map((c) => c.type),
    ['tx-rollback']
  );

  const complete = getTriggeredAudioCues(0.975, 0.99);
  assert.deepEqual(
    complete.map((c) => c.type),
    ['complete']
  );
});

test('getTriggeredAudioCues ignores backward scrubs and large timeline jumps', () => {
  assert.deepEqual(getTriggeredAudioCues(0.6, 0.2), []);
  assert.deepEqual(getTriggeredAudioCues(0.1, 0.8), []);
  assert.deepEqual(getTriggeredAudioCues(0.3, 0.3), []);
});
