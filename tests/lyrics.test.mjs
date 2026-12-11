import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseLrc, parsePlainTextLyrics } from '../dist/core/lyrics.js';

describe('lyrics.ts', () => {
  it('parses standard LRC with metadata, centiseconds, milliseconds, and repeated timestamps', () => {
    const lrc = [
      '[ti:Midnight Syntax]',
      '[ar:LYRVOX]',
      '[00:01.50]First line here',
      '[00:05.250][00:12.00]Repeated chorus',
      '[00:08.5]Second verse',
      '[00:10.00]   ',
    ].join('\n');

    const lines = parseLrc(lrc, 20);
    assert.equal(lines.length, 4);
    assert.deepEqual(
      lines.map((l) => [l.startSec, l.text]),
      [
        [1.5, 'First line here'],
        [5.25, 'Repeated chorus'],
        [8.5, 'Second verse'],
        [12, 'Repeated chorus'],
      ],
    );
    assert.ok(lines[0].endSec <= 5.25);
    assert.ok(lines[3].endSec <= 20);
  });

  it('distributes plain text lyrics evenly across duration while skipping section headers', () => {
    const plain = [
      '[Verse 1]',
      'Line one',
      'Line two',
      '',
      '[Chorus]',
      'Line three',
      'Line four',
    ].join('\n');

    const lines = parsePlainTextLyrics(plain, 24);
    assert.equal(lines.length, 4);
    assert.equal(lines[0].text, 'Line one');
    assert.equal(lines[3].text, 'Line four');
    for (let i = 1; i < lines.length; i++) {
      assert.ok(lines[i].startSec > lines[i - 1].startSec);
    }
    assert.ok(lines[3].endSec <= 24);
  });

  it('never clamps LRC endSec below startSec even when reported audio duration is tiny', () => {
    const lrc = [
      '[00:11.52]Mum-mum-mum-mah',
      '[00:15.54]Mum-mum-mum-mah',
      '[00:23.40]Mum-mum-mum-mah',
      '[00:25.01]I wanna hold em like they do in Texas please',
    ].join('\n');

    const lines = parseLrc(lrc, 0.1);
    assert.equal(lines.length, 4);
    for (const line of lines) {
      assert.ok(line.endSec > line.startSec + 0.5, `endSec (${line.endSec}) must exceed startSec (${line.startSec})`);
    }
    assert.equal(lines[0].endSec, 15.54);
    assert.equal(lines[2].endSec, 25.01);
  });
});
