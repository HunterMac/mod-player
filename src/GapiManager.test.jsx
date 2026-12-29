import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

const FOLDER = 'application/vnd.google-apps.folder';
const files = {
  root: [
    { id: 'dir1', name: 'Mods', mimeType: FOLDER },
    { id: 'song1', name: 'song.xm', mimeType: 'application/octet-stream' },
  ],
  dir1: [{ id: 'song2', name: 'inner.xm', mimeType: 'application/octet-stream' }],
};

let tokenConfig;
let requestAccessToken;
let list;
let load;
let now;

function grantToken(token) {
  return act(async () =>
    tokenConfig.callback({ access_token: token, expires_in: 3600 })
  );
}

beforeEach(async () => {
  vi.resetModules();
  now = 1_000_000;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  vi.spyOn(console, 'error').mockImplementation(() => {});

  // Report the Google scripts as loaded without touching the network.
  const append = document.body.appendChild.bind(document.body);
  vi.spyOn(document.body, 'appendChild').mockImplementation((node) => {
    if (node.tagName === 'SCRIPT') {
      queueMicrotask(() => node.onload());
      return node;
    }
    return append(node);
  });

  requestAccessToken = vi.fn();
  list = vi.fn(async ({ q }) => ({ result: { files: files[q.split("'")[1]] } }));
  window.gapi = {
    load: (_, { callback }) => callback(),
    client: { init: vi.fn(async () => {}), setToken: vi.fn(), drive: { files: { list } } },
  };
  window.google = {
    accounts: {
      oauth2: {
        initTokenClient: (config) => {
          tokenConfig = config;
          return { requestAccessToken };
        },
      },
    },
  };

  load = vi.fn();
  window.ChiptuneJsConfig = class {};
  window.ChiptuneJsPlayer = class {
    load = load;
    stop() {}
  };

  const { default: Main } = await import('./Main');
  render(<Main />);
  await act(async () => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

const clickLogin = () =>
  fireEvent.click(screen.getByRole('button', { name: /google drive login/i }));

test('lists files right after login', async () => {
  expect(list).not.toHaveBeenCalled();
  clickLogin();
  expect(requestAccessToken).toHaveBeenCalledTimes(1);
  await grantToken('t1');
  expect(await screen.findByText('song.xm')).toBeInTheDocument();
  expect(window.gapi.client.setToken).toHaveBeenLastCalledWith({ access_token: 't1' });
});

test('uses the token to load a module', async () => {
  clickLogin();
  await grantToken('t1');
  fireEvent.click(await screen.findByText('song.xm'));
  await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
  expect(load.mock.calls[0][2]).toEqual([{ key: 'Authorization', value: 'Bearer t1' }]);
  expect(requestAccessToken).toHaveBeenCalledTimes(1);
});

test('requests a new token when the old one has expired', async () => {
  clickLogin();
  await grantToken('t1');
  await screen.findByText('> Mods');
  now += 3600 * 1000;

  fireEvent.click(screen.getByText('> Mods'));
  expect(requestAccessToken).toHaveBeenCalledTimes(2);
  expect(list).toHaveBeenCalledTimes(1);
  await grantToken('t2');
  expect(await screen.findByText('inner.xm')).toBeInTheDocument();
  expect(window.gapi.client.setToken).toHaveBeenLastCalledWith({ access_token: 't2' });
});

test('login can be retried after the popup is closed', async () => {
  clickLogin();
  await act(async () => tokenConfig.error_callback({ type: 'popup_closed' }));
  expect(list).not.toHaveBeenCalled();
  clickLogin();
  expect(requestAccessToken).toHaveBeenCalledTimes(2);
  await grantToken('t1');
  expect(await screen.findByText('song.xm')).toBeInTheDocument();
});

const signOut = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'user menu' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Sign out' }));
};

test('user menu signs out and clears the Drive data', async () => {
  expect(screen.queryByRole('button', { name: 'user menu' })).toBeNull();
  clickLogin();
  await grantToken('t1');
  fireEvent.click(await screen.findByText('> Mods'));
  await screen.findByText('inner.xm');

  await signOut();
  expect(screen.queryByRole('button', { name: 'user menu' })).toBeNull();
  expect(screen.queryByText('inner.xm')).toBeNull();
  expect(screen.queryByText('Mods')).toBeNull();
  expect(window.gapi.client.setToken).toHaveBeenLastCalledWith(null);

  await waitFor(clickLogin);
  expect(requestAccessToken).toHaveBeenCalledTimes(2);
  await grantToken('t2');
  expect(await screen.findByText('song.xm')).toBeInTheDocument();
});

test('ignores a file list that arrives after sign out', async () => {
  let respond;
  list.mockImplementation(() => new Promise((resolve) => (respond = resolve)));
  clickLogin();
  await grantToken('t1');
  await waitFor(() => expect(list).toHaveBeenCalled());
  await signOut();
  await act(async () => respond({ result: { files: files.root } }));
  expect(screen.queryByText('song.xm')).toBeNull();
});
