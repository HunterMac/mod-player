import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

const files = [
  { id: 'one', name: 'one.xm', mimeType: 'audio/x-mod', isDir: false },
  { id: 'notes', name: 'notes.txt', mimeType: 'text/plain', isDir: false },
  { id: 'two', name: 'two.xm', mimeType: 'audio/x-mod', isDir: false },
];

let player;

class FakePlayer {
  currentPlayingNode = null;
  endedHandlers = [];
  played = [];
  onEnded(handler) {
    this.endedHandlers.push(handler);
  }
  removeHandler(_, handler) {
    this.endedHandlers = this.endedHandlers.filter((item) => item !== handler);
  }
  // The file ID is in the address, so it serves as the file content.
  load(url, callback) {
    callback(url.match(/files\/([^?]+)/)[1]);
  }
  play(buffer) {
    if (buffer === 'notes') {
      return false;
    }
    this.played.push(buffer);
    this.currentPlayingNode = {};
    return true;
  }
  stop() {
    this.currentPlayingNode = null;
  }
  end() {
    this.currentPlayingNode = null;
    this.endedHandlers.forEach((handler) => handler());
  }
  duration = () => 60;
  getCurrentTime = () => 0;
  setCurrentTime() {}
  setRepeatCount = vi.fn();
  metadata = () => ({ artist: '', title: '' });
}

beforeEach(async () => {
  vi.resetModules();
  window.ChiptuneJsConfig = class {};
  window.ChiptuneJsPlayer = FakePlayer;
  const { default: GapiManager } = await import('./GapiManager');
  vi.spyOn(GapiManager.getInstance(), 'getAuthHeaders').mockResolvedValue([]);
  const { default: PlayerManager } = await import('./PlayerManager');
  player = PlayerManager.getInstance().player;
  const { default: Main } = await import('./Main');
  render(<Main />);
  act(() => {
    window.dispatchEvent(
      new CustomEvent('googleFileListLoad', { detail: { items: files } })
    );
  });
  fireEvent.click(screen.getByText('one.xm'));
  await waitFor(() => expect(player.played).toEqual(['one']));
});

test('plays the next song and skips files that are not songs', async () => {
  act(() => player.end());
  await waitFor(() => expect(player.played).toEqual(['one', 'two']));
  act(() => player.end());
  await act(async () => {});
  expect(player.played).toEqual(['one', 'two']);
  expect(screen.getByRole('button', { name: 'play' })).toBeInTheDocument();
});

test('stops after the song when play next is off, and can play it again', async () => {
  fireEvent.click(screen.getByRole('button', { name: 'After song: Next' }));
  fireEvent.click(screen.getByRole('button', { name: 'After song: Repeat' }));
  expect(player.setRepeatCount).toHaveBeenLastCalledWith(0);
  expect(screen.getByRole('button', { name: /Play order/ })).toBeDisabled();
  act(() => player.end());
  await act(async () => {});
  expect(player.played).toEqual(['one']);
  fireEvent.click(screen.getByRole('button', { name: 'play' }));
  expect(player.played).toEqual(['one', 'one']);
  expect(screen.getByRole('button', { name: 'pause' })).toBeInTheDocument();
});

test('repeats the same song without another download', async () => {
  const load = vi.spyOn(player, 'load');
  fireEvent.click(screen.getByRole('button', { name: 'After song: Next' }));
  expect(player.setRepeatCount).toHaveBeenLastCalledWith(-1);
  act(() => player.end());
  await act(async () => {});
  expect(player.played).toEqual(['one', 'one']);
  expect(load).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'pause' })).toBeInTheDocument();
});

test('random order picks an unplayed file', async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.99);
  fireEvent.click(screen.getByRole('button', { name: 'Play order: In order' }));
  act(() => player.end());
  await waitFor(() => expect(player.played).toEqual(['one', 'two']));
  expect(
    screen.getByRole('button', { name: 'Play order: Random' })
  ).toBeInTheDocument();
});
