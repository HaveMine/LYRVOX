import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { codeifyLyrics, codeifySingleCue } from '../dist/core/codeify.js';

const SAMPLE_10 = [
  { startSec: 0.5, endSec: 3.0, text: 'Woke up late this morning' },
  { startSec: 3.1, endSec: 5.5, text: 'Staring at the ceiling fan' },
  { startSec: 5.6, endSec: 8.0, text: 'My heart still burns tonight' },
  { startSec: 8.1, endSec: 10.5, text: 'Coffee getting cold on the desk' },
  { startSec: 10.6, endSec: 13.0, text: 'Checking all the messages' },
  { startSec: 16.5, endSec: 19.0, text: 'Then you left without a goodbye' },
  { startSec: 19.2, endSec: 21.5, text: 'Leaving only pain and tears' },
  { startSec: 21.6, endSec: 24.0, text: 'Trying to stay calm today' },
  { startSec: 24.1, endSec: 26.5, text: 'Walking through the quiet street' },
  { startSec: 26.6, endSec: 29.0, text: 'Remembering our love forever' },
];

describe('codeify.ts', () => {
  it('uses sparse comments (~20-35%) in hybrid mode and never places comments back-to-back', async () => {
    const res = await codeifyLyrics(SAMPLE_10, {
      mode: 'hybrid',
      language: 'ts',
      visualStyle: 'vscode',
      disableAi: true,
    });
    assert.equal(res.cues.length, SAMPLE_10.length);

    let commentCount = 0;
    let prevWasComment = false;
    for (const cue of res.cues) {
      const isComment = cue.codeLines[0].startsWith('//');
      if (isComment) {
        assert.equal(prevWasComment, false, 'comments should never be back-to-back');
        commentCount++;
      }
      prevWasComment = isComment;
    }

    assert.ok(commentCount >= 2 && commentCount <= 4, `expected sparse comments (2..4), got ${commentCount}`);
    assert.equal(res.cues[0].codeLines[0].startsWith('//'), false, 'first line starts with clean syntax');
  });

  it('never injects [mm:ss] timestamps in Python or Terminal pure syntax', async () => {
    for (const cfg of [
      { language: 'py', visualStyle: 'vscode' },
      { language: 'bash', visualStyle: 'terminal' },
    ]) {
      const res = await codeifyLyrics(SAMPLE_10, {
        mode: 'pure',
        ...cfg,
        disableAi: true,
      });
      for (const cue of res.cues) {
        const joined = cue.codeLines.join('\n');
        assert.doesNotMatch(joined, /\[\d{2}:\d{2}\]/, `unexpected timestamp in ${cfg.language}: ${joined}`);
      }
    }
  });

  it('generates varied code syntax (not all quoted string wrappers) across pure, hybrid, and metaphor modes', async () => {
    const lazySong = [
      { startSec: 8.9, endSec: 14.11, text: "Today, I don't feel like doing anything" },
      { startSec: 14.11, endSec: 19.32, text: 'I just wanna lay in my bed' },
      { startSec: 19.32, endSec: 22.42, text: "Don't feel like picking up my phone" },
      { startSec: 22.42, endSec: 24.9, text: 'So leave a message at the tone' },
      { startSec: 24.9, endSec: 29.79, text: "'Cause today, I swear I'm not doing anything" },
      { startSec: 29.79, endSec: 33.26, text: "Uh, I'm gonna kick my feet up then stare at the fan" },
      { startSec: 33.26, endSec: 36.18, text: 'Turn the TV on, throw my hand in my pants' },
    ];

    for (const mode of ['pure', 'hybrid', 'metaphor']) {
      const res = await codeifyLyrics(lazySong, {
        mode,
        language: 'ts',
        visualStyle: 'vscode',
        disableAi: true,
      });
      const fullStringLines = res.cues.filter((c) => {
        const joined = c.codeLines.join('\n');
        return joined.includes(`"${c.originalLyric}"`);
      }).length;
      assert.ok(
        fullStringLines <= Math.ceil(lazySong.length * 0.35),
        `mode=${mode} has too many full-string wrappers (${fullStringLines}/${lazySong.length})`,
      );
    }

    // In pure mode, verify 100% of lyric words are preserved (none dropped/truncated)
    for (const lang of ['py', 'ts', 'rust', 'go', 'cpp', 'bash']) {
      const pureRes = await codeifyLyrics(lazySong, {
        mode: 'pure',
        language: lang,
        visualStyle: lang === 'bash' ? 'terminal' : 'vscode',
        disableAi: true,
      });
      for (const cue of pureRes.cues) {
        const words = cue.originalLyric
          .toLowerCase()
          .replace(/['’`]/g, '')
          .replace(/[^a-z0-9\s]/g, ' ')
          .split(/\s+/)
          .filter(Boolean);
        const flatCode = cue.codeLines.join(' ').toLowerCase().replace(/[^a-z0-9]/g, '');
        for (const w of words) {
          assert.ok(
            flatCode.includes(w),
            `[${lang}] missing word "${w}" from "${cue.originalLyric}" in: ${cue.codeLines.join(' | ')}`,
          );
        }
      }
    }
  });

  it('regenerates a single cue with codeifySingleCue without comments or with comments', async () => {
    const lyric = { startSec: 1, endSec: 4, text: 'Tonight I dream of you' };
    const pureCue = await codeifySingleCue(lyric, 0, {
      mode: 'hybrid',
      language: 'ts',
      visualStyle: 'vscode',
      aiProvider: 'none',
      includeComment: false,
      variantOffset: 1,
    });
    assert.equal(pureCue.cue.codeLines[0].startsWith('//'), false);
    assert.match(pureCue.cue.codeLines.join(' ').toLowerCase(), /tonight|dream/);

    const commentCue = await codeifySingleCue(lyric, 0, {
      mode: 'hybrid',
      language: 'ts',
      visualStyle: 'vscode',
      aiProvider: 'none',
      includeComment: true,
      variantOffset: 2,
    });
    assert.equal(commentCue.cue.codeLines[0], '// Tonight I dream of you');
    assert.ok(commentCue.cue.codeLines.length >= 2);
  });
});
