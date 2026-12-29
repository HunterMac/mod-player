// @vitest-environment node
// Runs public/chiptune2.js with the real libopenmpt build.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { runInThisContext } from 'node:vm';

const publicDir = resolve('public');
const read = (name) => readFileSync(resolve(publicDir, name));

let player;
let errors;

class FakeAudioContext {
  sampleRate = 48000;
  destination = {};
  createScriptProcessor() {
    return { context: this, connect: vi.fn(), disconnect: vi.fn() };
  }
}

const renderAudio = (node) => {
  const channels = [new Float32Array(2048), new Float32Array(2048)];
  node.onaudioprocess({
    outputBuffer: { getChannelData: (i) => channels[i] },
  });
  return channels;
};

beforeAll(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  globalThis.require = createRequire(import.meta.url);
  globalThis.__dirname = publicDir;
  await new Promise((ready) => {
    globalThis.libopenmpt = { onRuntimeInitialized: ready };
    runInThisContext(read('libopenmpt.js').toString());
  });
  globalThis.window = { AudioContext: FakeAudioContext };
  runInThisContext(read('chiptune2.js').toString());
});

beforeEach(() => {
  player = new globalThis.ChiptuneJsPlayer(new globalThis.ChiptuneJsConfig(-1, 100));
  player.touchLocked = false;
  errors = [];
  player.onError((error) => errors.push(error.type));
});

test('plays a module', () => {
  expect(player.play(read('rfchip001.xm'))).toBe(true);
  expect(player.metadata().title).toBe('RF chip #001');
  expect(player.duration()).toBeGreaterThan(90);
  const node = player.currentPlayingNode;
  const played = Array.from({ length: 20 }, () => renderAudio(node));
  expect(played.some(([left]) => left.some((sample) => sample !== 0))).toBe(true);
  expect(errors).toEqual([]);
});

test('rejects a file that is not a module', () => {
  player.play(read('rfchip001.xm'));
  expect(player.play(Buffer.from('%PDF-1.4 not a module'))).toBe(false);
  expect(player.currentPlayingNode).toBeNull();
  expect(errors).toEqual(['unsupported']);
});

test('a late audio callback after stop is not an error', () => {
  player.play(read('rfchip001.xm'));
  const node = player.currentPlayingNode;
  player.stop();
  renderAudio(node);
  expect(errors).toEqual([]);
});

test('reports the end of a module that does not repeat', () => {
  player.config.repeatCount = 0;
  const onEnded = vi.fn();
  player.onEnded(onEnded);
  player.play(read('rfchip001.xm'));
  const node = player.currentPlayingNode;
  player.setCurrentTime(player.duration() - 1);
  for (let i = 0; i < 1000 && player.currentPlayingNode; i++) {
    renderAudio(node);
  }
  expect(onEnded).toHaveBeenCalledTimes(1);
  expect(player.currentPlayingNode).toBeNull();
  player.removeHandler('onEnded', onEnded);
  player.fireEvent('onEnded');
  expect(onEnded).toHaveBeenCalledTimes(1);
  expect(errors).toEqual([]);
});

test('repeats the current module after a change of the repeat count', () => {
  player.config.repeatCount = 0;
  const onEnded = vi.fn();
  player.onEnded(onEnded);
  player.play(read('rfchip001.xm'));
  const node = player.currentPlayingNode;
  player.setRepeatCount(-1);
  player.setCurrentTime(player.duration() - 1);
  // About 4 seconds of audio
  for (let i = 0; i < 100; i++) {
    renderAudio(node);
  }
  expect(onEnded).not.toHaveBeenCalled();
  expect(player.currentPlayingNode).toBe(node);
  // This module repeats from 14.4 seconds.
  expect(player.getCurrentTime()).toBeGreaterThan(14.4);
  expect(player.getCurrentTime()).toBeLessThan(20);
});

test('reports a failed download', () => {
  let request;
  vi.stubGlobal(
    'XMLHttpRequest',
    class {
      constructor() {
        request = this;
      }
      open() {}
      send() {}
    }
  );
  const onLoad = vi.fn();
  const onError = vi.fn();
  player.load('url', onLoad, [], onError);
  request.status = 404;
  request.onload();
  expect(onError).toHaveBeenCalledTimes(1);
  request.onerror();
  expect(onError).toHaveBeenCalledTimes(2);
  expect(onLoad).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
