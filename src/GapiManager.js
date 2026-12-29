// Renew the access token this long before it expires.
const TOKEN_EXPIRY_MARGIN_MS = 60 * 1000;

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
    this.pendingToken = null;
    this.currentDirId = "root";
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

  openDir(id) {
    this.currentDirId = id;
    return this.ensureToken()
      .then(() => this.clientReady)
      .then(() => this.listFiles(id))
      .catch((error) => console.error("Could not list Google Drive files", error));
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
    this.settleToken(null);
    this.notifyAuthChange();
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
      .then(() => this.openDir(this.currentDirId))
      .catch((error) => console.error("Google sign-in failed", error));
  }

  // Forgets the token but keeps the access the user granted to the app.
  signOut() {
    this.accessToken = null;
    this.tokenExpiresAt = 0;
    this.currentDirId = "root";
    window.gapi?.client?.setToken(null);
    this.notifyAuthChange();
  }

  getAuthHeaders() {
    return this.ensureToken().then(() => [
      {
        key: "Authorization",
        value: "Bearer " + this.accessToken,
      },
    ]);
  }

  getFileUrl(id) {
    return `https://www.googleapis.com/drive/v3/files/${id}?alt=media`;
  }

  listFiles(dirId) {
    const id = dirId || "root";

    const options = {
      pageSize: 500,
      includeItemsFromAllDrives: false,
      spaces: "drive",
      fields: "nextPageToken, files(id, name, mimeType, parents)",
      q: `'${id}' in parents`,
    };

    window.gapi.client.setToken({ access_token: this.accessToken });
    return window.gapi.client.drive.files.list(options).then((response) => {
      if (this.accessToken === null) {
        return; // signed out while the request was running
      }
      const files = response.result.files;
      if (files && files.length > 0) {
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
            isDir,
          });
        });

        const event = new CustomEvent("googleFileListLoad", {
          detail: { items },
        });
        window.dispatchEvent(event);
      }
    });
  }
}

export default GapiManager;
