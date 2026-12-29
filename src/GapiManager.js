// Renew the access token this long before it expires.
const TOKEN_EXPIRY_MARGIN_MS = 60 * 1000;

// Session storage survives a page refresh but not closing the tab.
const TOKEN_STORAGE_KEY = "googleToken";

// Address parameter that holds the ID of an open shared folder.
const SHARED_FOLDER_PARAM = "folder";

// The ID goes into a Drive search query, so accept nothing but ID characters.
const FOLDER_ID = /^[\w-]{10,}$/;

// Accepts a Google Drive folder link, a link to this player or a folder ID.
export function parseFolderId(text) {
  const input = text.trim();
  const id =
    input.match(/\/folders\/([^/?#]+)/)?.[1] ??
    input.match(/[?&](?:id|folder)=([^&#]+)/)?.[1] ??
    input;
  return FOLDER_ID.test(id) ? id : null;
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.onload = resolve;
    script.onerror = () => reject(new Error(`Could not load ${src}`));
    document.body.appendChild(script);
  });
}

class GapiManager {
  constructor() {
    this.apiConfig = {
      apiKey: "AIzaSyC-q4z98BSwQFWRFtmCopQZbmOcu01SnNI",
      clientId: "643125844926-j2b9rdmvu7fdrs981r9el3s67ae73ktp.apps.googleusercontent.com",
      discoveryDocs: ["https://www.googleapis.com/discovery/v1/apis/drive/v3/rest"],
      scope: "https://www.googleapis.com/auth/drive.readonly",
    };
    this.tokenClient = null;
    this.accessToken = null;
    this.tokenExpiresAt = 0;
    this.restoreToken();
    this.pendingToken = null;
    // Set while a folder shared by link is open. It is read without a login.
    this.sharedFolderId = parseFolderId(
      new URLSearchParams(window.location.search).get(SHARED_FOLDER_PARAM) ?? ""
    );
    this.currentDirId = this.sharedFolderId ?? "root";
    window.addEventListener("listLoadDir", this.onListLoadDir.bind(this));
    this.clientReady = this.loadGapi();
    this.clientReady.catch((error) =>
      console.error("Could not initialize Google Drive client", error)
    );
    this.loadIdentityServices().catch((error) =>
      console.error("Could not initialize Google sign-in", error)
    );
  }

  static getInstance() {
    if (!this.instance) {
      this.instance = new GapiManager();
    }
    return this.instance;
  }

  onListLoadDir(event) {
    this.openDir(event.detail.id);
  }

  // "root" is the top folder: the shared folder, or the user's own Drive.
  openDir(dirId) {
    const isShared = this.sharedFolderId !== null;
    const id = isShared && dirId === "root" ? this.sharedFolderId : dirId;
    this.currentDirId = id;
    return (isShared ? Promise.resolve() : this.ensureToken())
      .then(() => this.clientReady)
      .then(() => this.listFiles(id, isShared))
      .catch((error) => {
        console.error("Could not list Google Drive files", error);
        if (isShared) {
          if (id === this.currentDirId) {
            window.dispatchEvent(new CustomEvent("sharedFolderError"));
          }
        } else if (error?.status === 401) {
          this.signOut(); // Google no longer accepts the token
        }
      });
  }

  // Returns false when the text is not a folder link.
  openSharedFolder(text) {
    const id = parseFolderId(text);
    if (id === null) {
      return false;
    }
    this.setSharedFolder(id);
    this.openDir(id);
    return true;
  }

  // Leaves the shared folder only after the login succeeded.
  openMyDrive() {
    return this.ensureToken()
      .then(() => {
        this.setSharedFolder(null);
        return this.openDir("root");
      })
      .catch((error) => console.error("Google sign-in failed", error));
  }

  // Keeps the folder in the address, so the page can be refreshed or shared.
  setSharedFolder(id) {
    this.sharedFolderId = id;
    this.currentDirId = id ?? "root";
    const url = new URL(window.location.href);
    if (id === null) {
      url.searchParams.delete(SHARED_FOLDER_PARAM);
    } else {
      url.searchParams.set(SHARED_FOLDER_PARAM, id);
    }
    window.history.replaceState(window.history.state, "", url);
    window.dispatchEvent(new CustomEvent("sharedFolderChange", { detail: { id } }));
  }

  loadGapi() {
    return loadScript("https://apis.google.com/js/api.js")
      .then(
        () =>
          new Promise((resolve, reject) => {
            window.gapi.load("client", { callback: resolve, onerror: reject });
          })
      )
      .then(() =>
        window.gapi.client.init({
          apiKey: this.apiConfig.apiKey,
          discoveryDocs: this.apiConfig.discoveryDocs,
        })
      );
  }

  loadIdentityServices() {
    return loadScript("https://accounts.google.com/gsi/client").then(() => {
      this.tokenClient = window.google.accounts.oauth2.initTokenClient({
        client_id: this.apiConfig.clientId,
        scope: this.apiConfig.scope,
        callback: (response) => this.onTokenResponse(response),
        error_callback: (error) => this.settleToken(error),
      });
    });
  }

  onTokenResponse(response) {
    if (response.error) {
      this.settleToken(response);
      return;
    }
    this.accessToken = response.access_token;
    this.tokenExpiresAt = Date.now() + Number(response.expires_in) * 1000;
    this.storeToken();
    this.settleToken(null);
    this.notifyAuthChange();
  }

  // Storage can be blocked by the browser. Login then lasts until a refresh.
  storeToken() {
    try {
      if (this.accessToken === null) {
        window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
      } else {
        window.sessionStorage.setItem(
          TOKEN_STORAGE_KEY,
          JSON.stringify({
            accessToken: this.accessToken,
            expiresAt: this.tokenExpiresAt,
          })
        );
      }
    } catch (error) {
      console.error("Could not store the Google login", error);
    }
  }

  restoreToken() {
    try {
      const stored = JSON.parse(window.sessionStorage.getItem(TOKEN_STORAGE_KEY));
      if (stored) {
        this.accessToken = stored.accessToken;
        this.tokenExpiresAt = stored.expiresAt;
      }
    } catch (error) {
      console.error("Could not restore the Google login", error);
    }
    if (!this.hasValidToken()) {
      this.accessToken = null;
      this.tokenExpiresAt = 0;
    }
  }

  notifyAuthChange() {
    window.dispatchEvent(
      new CustomEvent("googleAuthChange", {
        detail: { signedIn: this.accessToken !== null },
      })
    );
  }

  settleToken(error) {
    const pending = this.pendingToken;
    this.pendingToken = null;
    if (!pending) {
      return;
    }
    if (error) {
      pending.reject(error);
    } else {
      pending.resolve();
    }
  }

  hasValidToken() {
    return (
      this.accessToken !== null &&
      Date.now() < this.tokenExpiresAt - TOKEN_EXPIRY_MARGIN_MS
    );
  }

  // Opens a Google popup, so call it only in response to a user action.
  requestToken() {
    if (!this.tokenClient) {
      return Promise.reject(new Error("Google sign-in is not loaded yet"));
    }
    if (!this.pendingToken) {
      const pending = {};
      pending.promise = new Promise((resolve, reject) => {
        pending.resolve = resolve;
        pending.reject = reject;
      });
      this.pendingToken = pending;
      this.tokenClient.requestAccessToken({ prompt: "" });
    }
    return this.pendingToken.promise;
  }

  // Google Identity Services does not refresh tokens by itself.
  ensureToken() {
    return this.hasValidToken() ? Promise.resolve() : this.requestToken();
  }

  signIn() {
    return this.requestToken()
      .then(() =>
        this.sharedFolderId === null
          ? this.openDir(this.currentDirId)
          : this.openMyDrive()
      )
      .catch((error) => console.error("Google sign-in failed", error));
  }

  // Forgets the token but keeps the access the user granted to the app.
  signOut() {
    this.accessToken = null;
    this.tokenExpiresAt = 0;
    this.storeToken();
    if (this.sharedFolderId === null) {
      this.currentDirId = "root";
    }
    window.gapi?.client?.setToken(null);
    this.notifyAuthChange();
  }

  getAuthHeaders() {
    if (this.sharedFolderId !== null) {
      return Promise.resolve([]); // the file address contains the API key
    }
    return this.ensureToken().then(() => [
      {
        key: "Authorization",
        value: "Bearer " + this.accessToken,
      },
    ]);
  }

  getFileUrl(id) {
    if (this.sharedFolderId === null) {
      return `https://www.googleapis.com/drive/v3/files/${id}?alt=media`;
    }
    // Without a login, use Google's media download path. On the normal path
    // Google can block a network as "automated queries" (403 without CORS).
    return `https://www.googleapis.com/download/drive/v3/files/${id}?alt=media&key=${this.apiConfig.apiKey}`;
  }

  async listFiles(dirId, isShared) {
    const id = dirId || "root";

    const options = {
      pageSize: 500,
      includeItemsFromAllDrives: false,
      spaces: "drive",
      fields: "nextPageToken, files(id, name, mimeType, parents)",
      q: `'${id}' in parents and trashed = false`,
    };

    const files = [];
    let pageToken;
    do {
      // Without a token the client sends only the API key.
      window.gapi.client.setToken(
        isShared ? null : { access_token: this.accessToken }
      );
      const response = await window.gapi.client.drive.files.list(
        pageToken ? { ...options, pageToken } : options
      );
      if (!isShared && this.accessToken === null) {
        return; // signed out while the request was running
      }
      if (id !== this.currentDirId) {
        return; // another folder was opened while the request was running
      }
      files.push(...(response.result.files || []));
      pageToken = response.result.nextPageToken;
    } while (pageToken);

    const dirMimeType = "application/vnd.google-apps.folder";
    files.sort((a, b) => {
      const isDirA = a.mimeType === dirMimeType ? 1 : 0;
      const isDirB = b.mimeType === dirMimeType ? 1 : 0;
      return isDirB - isDirA;
    });

    const items = [];
    files.forEach((file) => {
      let isDir = file.mimeType === dirMimeType;
      items.push({
        id: file.id,
        name: file.name,
        mimeType: file.mimeType,
        isDir,
      });
    });

    const event = new CustomEvent("googleFileListLoad", {
      detail: { items },
    });
    window.dispatchEvent(event);
  }
}

export default GapiManager;
