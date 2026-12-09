import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  cleanDownloaderJunk,
  filterAndShiftLyrics,
  parseFilenameFallback,
  parseTimeToSec,
} from '../dist/core/audio.js';

describe('audio.ts', () => {
  it('strips common downloader domains, bitrates, and official video tags', () => {
    const cleaned = cleanDownloaderJunk(
      'Bruno Mars - The Lazy Song (Official Music Video) [ytmp3.cc] 320kbps',
    );
    assert.equal(cleaned, 'Bruno Mars - The Lazy Song');

    const cleaned2 = cleanDownloaderJunk('niki_lowkey_savetube.me_128k');
    assert.equal(cleaned2, 'niki lowkey');
  });

  it('extracts artist and title cleanly from filename fallback', () => {
    const parsed = parseFilenameFallback('/music/bruno mars - the lazy song (Official Audio) [320kbps].mp3');
    assert.equal(parsed.artist, 'Bruno Mars');
    assert.equal(parsed.title, 'The Lazy Song');

    const noArtist = parseFilenameFallback('/music/midnight_syntax_ytmp3.mp3');
    assert.equal(noArtist.artist, 'Unknown Artist');
    assert.equal(noArtist.title, 'Midnight Syntax');
  });

  it('parses seconds, mm:ss, and hh:mm:ss time strings', () => {
    assert.equal(parseTimeToSec('42.5'), 42.5);
    assert.equal(parseTimeToSec('0:45'), 45);
    assert.equal(parseTimeToSec('1:15.25'), 75.25);
    assert.equal(parseTimeToSec('1:02:03'), 3723);
    assert.equal(parseTimeToSec(''), undefined);
    assert.equal(parseTimeToSec('-5'), undefined);
    assert.equal(parseTimeToSec('invalid'), undefined);
  });

  it('filters and shifts lyrics into a trimmed clip window starting at 0', () => {
    const lyrics = [
      { startSec: 2, endSec: 6, text: 'before' },
      { startSec: 10, endSec: 14, text: 'clip-1' },
      { startSec: 15, endSec: 22, text: 'clip-2' },
      { startSec: 30, endSec: 34, text: 'after' },
    ];
    const clipped = filterAndShiftLyrics(lyrics, 10, 20);
    assert.equal(clipped.length, 2);
    assert.equal(clipped[0].text, 'clip-1');
    assert.equal(clipped[0].startSec, 0);
    assert.equal(clipped[0].endSec, 4);
    assert.equal(clipped[1].text, 'clip-2');
    assert.equal(clipped[1].startSec, 5);
    assert.equal(clipped[1].endSec, 10);
  });
});
