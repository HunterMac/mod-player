import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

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
let play;
let now;

function grantToken(token) {
  return act(async () =>
    tokenConfig.callback({ access_token: token, expires_in: 3600 })
  );
}

// The app never removes its window listeners, so a page opened earlier would
// keep reacting to events and call the mocks of the current test.
const appEvents = [
  'listLoadDir',
  'googleFileListLoad',
  'googleAuthChange',
  'sharedFolderChange',
  'sharedFolderError',
];
const appListeners = [];

const trackAppListeners = () => {
  const add = window.addEventListener.bind(window);
  vi.spyOn(window, 'addEventListener').mockImplementation((type, listener, options) => {
    if (appEvents.includes(type)) {
      appListeners.push([type, listener]);
    }
    add(type, listener, options);
  });
};

const closePage = () => {
  cleanup();
  appListeners.splice(0).forEach(([type, listener]) =>
    window.removeEventListener(type, listener)
  );
};

const openPage = async () => {
  vi.resetModules();
  const { default: Main } = await import('./Main');
  render(<Main />);
  await act(async () => {});
};

const refreshPage = () => {
  closePage();
  return openPage();
};

beforeEach(async () => {
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/');
  trackAppListeners();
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
  play = vi.fn(() => true);
  window.ChiptuneJsConfig = class {};
  window.ChiptuneJsPlayer = class {
    load = load;
    play = play;
    stop() {}
    onEnded() {}
    removeHandler() {}
    duration() {
      return 60;
    }
    metadata() {
      return { artist: '', title: '' };
    }
  };

  await openPage();
});

afterEach(() => {
  closePage();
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
  await screen.findByRole('button', { name: 'Mods' });
  now += 3600 * 1000;

  fireEvent.click(screen.getByRole('button', { name: 'Mods' }));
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
  fireEvent.click(await screen.findByRole('button', { name: 'Mods' }));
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

test('ignores a module that finishes downloading after another was selected', async () => {
  files.root.push({ id: 'song3', name: 'other.xm', mimeType: 'application/octet-stream' });
  clickLogin();
  await grantToken('t1');
  fireEvent.click(await screen.findByText('song.xm'));
  await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByText('other.xm'));
  await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  files.root.pop();

  await act(async () => load.mock.calls[1][1]('other'));
  await act(async () => load.mock.calls[0][1]('song'));
  expect(play.mock.calls).toEqual([['other']]);
  expect(screen.getByText('other.xm', { selector: 'p' })).toBeInTheDocument();
});

test('ignores a file list that arrives after another folder was opened', async () => {
  clickLogin();
  await grantToken('t1');
  await screen.findByRole('button', { name: 'Mods' });
  const respond = {};
  list.mockImplementation(
    ({ q }) => new Promise((resolve) => (respond[q.split("'")[1]] = resolve))
  );
  fireEvent.click(screen.getByRole('button', { name: 'Mods' }));
  await waitFor(() => expect(respond.dir1).toBeDefined());
  fireEvent.click(document.querySelector('nav [data-index="0"]'));
  await waitFor(() => expect(respond.root).toBeDefined());

  await act(async () => respond.root({ result: { files: [...files.root] } }));
  await act(async () => respond.dir1({ result: { files: [...files.dir1] } }));
  expect(screen.getByText('song.xm')).toBeInTheDocument();
  expect(screen.queryByText('inner.xm')).toBeNull();
});

test('shows a message for an empty folder', async () => {
  expect(screen.queryByText('No files')).toBeNull();
  clickLogin();
  await grantToken('t1');
  await screen.findByRole('button', { name: 'Mods' });
  list.mockImplementation(async () => ({ result: { files: [] } }));
  // The second click happens before the folder has loaded.
  fireEvent.click(screen.getByRole('button', { name: 'Mods' }));
  fireEvent.click(screen.getByRole('button', { name: 'Mods' }));
  expect(await screen.findByText('No files')).toBeInTheDocument();
  expect(screen.queryByText('song.xm')).toBeNull();
  expect(screen.getAllByText('Mods')).toHaveLength(1);

  await signOut();
  expect(screen.queryByText('No files')).toBeNull();
});

const openFile = async (name, mimeType) => {
  list.mockImplementation(async () => ({
    result: { files: [{ id: 'file', name, mimeType }] },
  }));
  clickLogin();
  await grantToken('t1');
  fireEvent.click(await screen.findByText(name));
  await act(async () => {});
};

test.each([
  ['notes.pdf', 'application/pdf', 'File not supported: notes.pdf (not an audio file)'],
  ['song.mp3', 'audio/mpeg', 'File not supported: song.mp3'],
  ['data.bin', 'application/octet-stream', 'File not supported: data.bin'],
])('reports that %s is not supported', async (name, mimeType, message) => {
  play.mockReturnValue(false);
  await openFile(name, mimeType);
  await act(async () => load.mock.calls[0][1]('buffer'));
  expect(screen.getByText(message)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'play' })).toBeInTheDocument();
});

test('does not download Google documents', async () => {
  await openFile('Plan', 'application/vnd.google-apps.document');
  expect(load).not.toHaveBeenCalled();
  expect(
    screen.getByText('File not supported: Plan (not an audio file)')
  ).toBeInTheDocument();
});

test('reports a failed download until another module plays', async () => {
  await openFile('song.xm', 'audio/xm');
  await act(async () => load.mock.calls[0][3]());
  expect(screen.getByText('Could not download: song.xm')).toBeInTheDocument();

  fireEvent.click(screen.getByText('song.xm'));
  await act(async () => {});
  expect(screen.queryByText('Could not download: song.xm')).toBeNull();
  await act(async () => load.mock.calls[1][1]('buffer'));
  expect(screen.getByRole('button', { name: 'pause' })).toBeInTheDocument();

  // A late error of the first download must not affect the second one.
  await act(async () => load.mock.calls[0][3]());
  expect(screen.queryByText('Could not download: song.xm')).toBeNull();
});

const loginButton = () => screen.queryByRole('button', { name: /google drive login/i });

test('stays logged in after a page refresh', async () => {
  clickLogin();
  await grantToken('t1');
  await screen.findByText('song.xm');

  await refreshPage();
  expect(await screen.findByText('song.xm')).toBeInTheDocument();
  expect(loginButton()).toBeNull();
  expect(requestAccessToken).toHaveBeenCalledTimes(1);
  expect(window.gapi.client.setToken).toHaveBeenLastCalledWith({ access_token: 't1' });
});

test('asks for login after a refresh when the token has expired', async () => {
  clickLogin();
  await grantToken('t1');
  await screen.findByText('song.xm');
  now += 3600 * 1000;

  await refreshPage();
  expect(loginButton()).toBeInTheDocument();
  expect(list).toHaveBeenCalledTimes(1);
  expect(requestAccessToken).toHaveBeenCalledTimes(1);
});

test('stays logged out after a refresh when the user signed out', async () => {
  clickLogin();
  await grantToken('t1');
  await screen.findByText('song.xm');
  await signOut();

  await refreshPage();
  expect(loginButton()).toBeInTheDocument();
});

test('asks for login when Google rejects the restored token', async () => {
  clickLogin();
  await grantToken('t1');
  await screen.findByText('song.xm');
  list.mockRejectedValue({ status: 401 });

  await refreshPage();
  await waitFor(() => expect(loginButton()).toBeInTheDocument());
  expect(window.sessionStorage).toHaveLength(0);
});

test('lists the files of all pages and leaves out trashed files', async () => {
  const pages = {
    first: { files: [files.root[1]], nextPageToken: 'second' },
    second: { files: [], nextPageToken: 'third' },
    third: { files: [files.root[0]] },
  };
  list.mockImplementation(async ({ pageToken = 'first' }) => ({ result: pages[pageToken] }));
  clickLogin();
  await grantToken('t1');

  await screen.findByText('song.xm');
  // Folders come first, even when they are on the last page.
  expect(screen.getAllByRole('listitem').slice(-2).map((item) => item.textContent)).toEqual([
    'Mods',
    'song.xm',
  ]);
  expect(list).toHaveBeenCalledTimes(3);
  list.mock.calls.forEach(([{ q }]) =>
    expect(q).toBe("'root' in parents and trashed = false")
  );
});

test('stops loading pages after another folder was opened', async () => {
  clickLogin();
  await grantToken('t1');
  await screen.findByRole('button', { name: 'Mods' });
  let respond;
  list.mockImplementationOnce(() => new Promise((resolve) => (respond = resolve)));
  fireEvent.click(screen.getByRole('button', { name: 'Mods' }));
  await waitFor(() => expect(respond).toBeDefined());
  fireEvent.click(document.querySelector('nav [data-index="0"]'));
  await waitFor(() => expect(list).toHaveBeenCalledTimes(3));

  await act(async () => respond({ result: { files: files.dir1, nextPageToken: 'second' } }));
  expect(list).toHaveBeenCalledTimes(3);
  expect(screen.queryByText('inner.xm')).toBeNull();
});

const SHARED_ID = '1aBcDeFgHiJkLmNoP-_';
const SHARED_LINK = `https://drive.google.com/drive/folders/${SHARED_ID}?usp=sharing`;

const openLink = async (link) => {
  fireEvent.change(screen.getByLabelText(/shared google drive folder link/i), {
    target: { value: link },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Open' }));
  await act(async () => {});
};

describe('shared folder', () => {
  beforeEach(() => {
    files[SHARED_ID] = [
      { id: 'dir1', name: 'Shared mods', mimeType: FOLDER },
      { id: 'song4', name: 'shared.xm', mimeType: 'audio/x-mod' },
    ];
  });

  afterEach(() => {
    delete files[SHARED_ID];
  });

  test('opens and plays without a login', async () => {
    await openLink(SHARED_LINK);
    fireEvent.click(await screen.findByText('shared.xm'));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));

    expect(load.mock.calls[0][0]).toMatch(/\/download\/drive\/v3\/files\/song4\?alt=media&key=.+/);
    expect(load.mock.calls[0][2]).toEqual([]);
    expect(window.gapi.client.setToken).toHaveBeenLastCalledWith(null);
    expect(requestAccessToken).not.toHaveBeenCalled();
    expect(window.location.search).toBe(`?folder=${SHARED_ID}`);
  });

  test('opens subfolders and returns to the shared folder', async () => {
    await openLink(SHARED_LINK);
    fireEvent.click(await screen.findByRole('button', { name: 'Shared mods' }));
    expect(await screen.findByText('inner.xm')).toBeInTheDocument();
    fireEvent.click(document.querySelector('nav [data-index="0"]'));
    expect(await screen.findByText('shared.xm')).toBeInTheDocument();
    expect(requestAccessToken).not.toHaveBeenCalled();
  });

  test('opens from the page address', async () => {
    window.history.replaceState(null, '', `/?folder=${SHARED_ID}`);
    await refreshPage();
    expect(await screen.findByText('shared.xm')).toBeInTheDocument();
    expect(requestAccessToken).not.toHaveBeenCalled();
  });

  test.each(['', 'hello', 'https://drive.google.com/file/d/1aBcDeFgHiJkLmNoP/view', "x' or 'y' in parents"])(
    'rejects %j',
    async (text) => {
      await openLink(text);
      expect(screen.getByText('This is not a Google Drive folder link')).toBeInTheDocument();
      expect(list).not.toHaveBeenCalled();
      expect(window.location.search).toBe('');
    }
  );

  test('reports a folder that is not shared', async () => {
    list.mockRejectedValueOnce({ status: 404 });
    await openLink(SHARED_LINK);
    expect(await screen.findByText(/could not open the folder/i)).toBeInTheDocument();
    await openLink(SHARED_LINK);
    expect(await screen.findByText('shared.xm')).toBeInTheDocument();
    expect(screen.queryByText(/could not open the folder/i)).toBeNull();
  });

  test('login switches to the own Drive', async () => {
    await openLink(SHARED_LINK);
    await screen.findByText('shared.xm');
    clickLogin();
    await grantToken('t1');
    expect(await screen.findByText('song.xm')).toBeInTheDocument();
    expect(screen.queryByText('shared.xm')).toBeNull();
    expect(window.location.search).toBe('');
    expect(window.gapi.client.setToken).toHaveBeenLastCalledWith({ access_token: 't1' });
  });

  test('a logged-in user can open it, sign out and keep it open', async () => {
    clickLogin();
    await grantToken('t1');
    await screen.findByText('song.xm');
    await openLink(SHARED_LINK);
    expect(await screen.findByText('shared.xm')).toBeInTheDocument();
    expect(window.gapi.client.setToken).toHaveBeenLastCalledWith(null);

    await signOut();
    expect(screen.getByText('shared.xm')).toBeInTheDocument();
  });

  test('a logged-in user can return to the own Drive', async () => {
    clickLogin();
    await grantToken('t1');
    await openLink(SHARED_LINK);
    await screen.findByText('shared.xm');
    fireEvent.click(screen.getByRole('button', { name: 'My Google Drive' }));
    expect(await screen.findByText('song.xm')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'My Google Drive' })).toBeNull();
    expect(requestAccessToken).toHaveBeenCalledTimes(1);
  });
});
