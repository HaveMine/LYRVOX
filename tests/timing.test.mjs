import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computeVisibleChars,
  findLyricOffsetInLine,
  resolveCueEndSec,
  scheduleCueLines,
} from '../dist/core/timing.js';

describe('timing.ts', () => {
  it('finds lyric offset inside quoted syntax and comments', () => {
    assert.equal(
      findLyricOffsetInLine('memory.append("Turn the TV on")', 'Turn the TV on'),
      15,
    );
    assert.equal(
      findLyricOffsetInLine('$ printf "%s\\n" "Turn the TV on"', 'Turn the TV on'),
      17,
    );
    assert.equal(findLyricOffsetInLine('// Turn the TV on', 'Turn the TV on'), 3);
    assert.equal(findLyricOffsetInLine('  # Turn the TV on', 'Turn the TV on'), 4);
    assert.equal(findLyricOffsetInLine('if heart.beats:', 'Turn the TV on'), -1);
  });

  it('pre-rolls syntax prefix so the first lyric character lands on the beat', () => {
    const raw = 'memory.append("Turn the TV on, throw my hand in my pants")';
    const scheduled = scheduleCueLines([raw], 33.26, 36.18, 'Turn the TV on, throw my hand in my pants', 30.5);
    assert.equal(scheduled.lines.length, 1);
    const st = scheduled.lines[0];
    assert.ok(st.startSec < 33.26, 'prefix should pre-roll before startSec');
    assert.ok(Math.abs(st.lyricStartSec - 33.26) < 0.01, 'lyric should begin on startSec');

    const atBeat = computeVisibleChars(33.26, raw.length, st);
    assert.equal(raw.slice(0, atBeat), 'memory.append("T');
  });

  it('pre-rolls multi-line wrapper before the lyric line', () => {
    const lines = ['if heart.beats:', '    echo("Hello midnight")'];
    const scheduled = scheduleCueLines(lines, 10.0, 13.0, 'Hello midnight', 7.0);
    assert.equal(scheduled.lines.length, 2);
    assert.ok(scheduled.lines[0].endSec <= 10.0, 'wrapper line finishes before lyric beat');
    const atBeat = computeVisibleChars(10.0, lines[1].length, scheduled.lines[1]);
    assert.equal(lines[1].slice(0, atBeat), '    echo("H');
  });

  it('never overlaps the previous cue typing end when cues are tight', () => {
    const scheduled = scheduleCueLines(['print("Fast line")'], 5.0, 6.2, 'Fast line', 4.98);
    assert.ok(scheduled.effectiveStartSec >= 4.98, 'should clamp pre-roll after previous cue');
    assert.ok(scheduled.typingEndSec <= 6.2, 'typing finishes within cue window');
  });

  it('repairs corrupt endSec <= startSec so typing animates smoothly character by character', () => {
    assert.equal(resolveCueEndSec(23.4, 0.1, 25.01), 25.01);
    assert.equal(resolveCueEndSec(25.01, 0.1), 27.51);

    const raw = 'print("Mum-mum-mum-mah")';
    const safeEnd = resolveCueEndSec(23.4, 0.1, 25.01);
    const scheduled = scheduleCueLines([raw], 23.4, safeEnd, 'Mum-mum-mum-mah', 21.0);
    const st = scheduled.lines[0];
    assert.ok(st.endSec - st.startSec >= 0.8, 'line should have readable typing duration');

    const cStart = computeVisibleChars(st.startSec + 0.05, raw.length, st);
    const cMid = computeVisibleChars((st.startSec + st.endSec) / 2, raw.length, st);
    const cEnd = computeVisibleChars(st.endSec + 0.05, raw.length, st);
    assert.ok(cStart < cMid && cMid < cEnd, `expected progressive typing: ${cStart} < ${cMid} < ${cEnd}`);
    assert.equal(cEnd, raw.length);
  });
});
