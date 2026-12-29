import "./Main.css";
import { useEffect, useRef, useState } from "react";
import Grid from "@mui/material/Grid";
import Button from "@mui/material/Button";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemText from "@mui/material/ListItemText";
import Link from "@mui/material/Link";
import Breadcrumbs from "@mui/material/Breadcrumbs";
import NavigateNextIcon from "@mui/icons-material/NavigateNext";
import FolderIcon from "@mui/icons-material/Folder";
import GapiManager from "./GapiManager";
import PlayControls from "./PlayControls";
import { advanceQueue, createQueue } from "./playQueue";
import SharedFolderForm from "./SharedFolderForm";
import UserMenu from "./UserMenu";

const gapiManager = GapiManager.getInstance();
const breadcrumbLinkStyle = {
  cursor: "pointer",
};

const fileListStyle = {
  width: "100%",
  maxWidth: "40vw",
  position: "relative",
  overflow: "auto",
  flex: "1 1 0",
  minHeight: 0,
  padding: 0,
  marginLeft: "1vw",
  "& ul": { padding: 0 },
  "& div": { padding: 0 },
  "& span": { fontSize: 20, lineHeight: "inherit" },
  scrollbarWidth: "auto",
  "&::-webkit-scrollbar": {
    width: "0.4em",
  },
  "&::-webkit-scrollbar-track": {
    background: "#f1f1f1",
  },
  "&::-webkit-scrollbar-thumb": {
    backgroundColor: "#888",
  },
  "&::-webkit-scrollbar-thumb:hover": {
    background: "#555",
  },
};

function Main() {
  // null until a folder has been loaded
  const [fileList, setFileList] = useState(null);
  const [moduleInfo, setModuleInfo] = useState({});
  const queue = useRef(null);
  const [signedIn, setSignedIn] = useState(() => gapiManager.hasValidToken());
  const [sharedFolderId, setSharedFolderId] = useState(
    gapiManager.sharedFolderId
  );
  const [breadcrumbs] = useState([
    <Link
      underline="none"
      key="0"
      color="inherit"
      data-index="0"
      sx={breadcrumbLinkStyle}
      onClick={() => onBreadcrumbClick("root", 1)}
    >
      <FolderIcon sx={{ fontSize: 36 }} />
    </Link>,
  ]);

  const onGoogleFileListLoad = (event) => {
    setFileList(event.detail.items);
  };

  window.addEventListener("googleFileListLoad", onGoogleFileListLoad);

  useEffect(() => {
    const onGoogleAuthChange = (event) => {
      setSignedIn(event.detail.signedIn);
      if (!event.detail.signedIn && gapiManager.sharedFolderId === null) {
        breadcrumbs.splice(1);
        setFileList(null);
      }
    };
    window.addEventListener("googleAuthChange", onGoogleAuthChange);
    return () =>
      window.removeEventListener("googleAuthChange", onGoogleAuthChange);
  }, [breadcrumbs]);

  useEffect(() => {
    const onSharedFolderChange = (event) => {
      breadcrumbs.splice(1);
      setFileList(null);
      setSharedFolderId(event.detail.id);
    };
    window.addEventListener("sharedFolderChange", onSharedFolderChange);
    return () =>
      window.removeEventListener("sharedFolderChange", onSharedFolderChange);
  }, [breadcrumbs]);

  // Load the files when the address contains a shared folder or the login was
  // restored after a page refresh.
  useEffect(() => {
    if (gapiManager.sharedFolderId !== null || gapiManager.hasValidToken()) {
      gapiManager.openDir("root");
    }
  }, []);

  const onBreadcrumbClick = (id, index) => {
    const event = new CustomEvent("listLoadDir", { detail: { id } });
    breadcrumbs.splice(index);
    window.dispatchEvent(event);
  };

  const onListDirClick = (id, name) => {
    const event = new CustomEvent("listLoadDir", { detail: { id } });
    const itemIndex = breadcrumbs.length + 1;
    // The folder can be clicked again while it is still loading.
    if (breadcrumbs[breadcrumbs.length - 1].key !== id) {
      breadcrumbs.push(
        <Link
          key={id}
          underline="none"
          color="inherit"
          sx={breadcrumbLinkStyle}
          onClick={() => onBreadcrumbClick(id, itemIndex)}
        >
          {" "}
          {name}{" "}
        </Link>
      );
    }
    window.dispatchEvent(event);
  };

  const playFile = (file, isAutomatic) =>
    setModuleInfo({
      url: gapiManager.getFileUrl(file.id),
      fileName: file.name,
      mimeType: file.mimeType,
      isAutomatic,
    });

  const onFileClick = (file) => {
    queue.current = createQueue(
      fileList.filter((item) => !item.isDir),
      file
    );
    playFile(file, false);
  };

  const onPlayNext = (isRandom) => {
    const file = queue.current && advanceQueue(queue.current, isRandom);
    if (file) {
      playFile(file, true);
    }
  };

  const renderList = (nodes) => {
    if (nodes === null) {
      return null;
    }
    if (nodes.length === 0) {
      return (
        <ListItem disablePadding dense>
          <ListItemText primary="No files" sx={{ color: "grey.500" }} />
        </ListItem>
      );
    }
    return nodes.map((node) => {
      return (
        <ListItem key={node.id} disablePadding dense>
          <ListItemButton
            onClick={() =>
              node.isDir
                ? onListDirClick(node.id, node.name)
                : onFileClick(node)
            }
          >
            {/* The left margin hides the icon's empty side to align it with file names. */}
            {node.isDir && (
              <FolderIcon
                fontSize="small"
                sx={{ color: "grey.400", marginLeft: "-2px", marginRight: "6px" }}
              />
            )}
            <ListItemText primary={node.name} />
          </ListItemButton>
        </ListItem>
      );
    });
  };

  return (
    <div className="Main">
      <header className="App-header">
        {signedIn && <UserMenu onSignOut={() => gapiManager.signOut()} />}
        <Grid
          container
          spacing={2}
          direction={{ xs: "column", md: "row" }}
          wrap="nowrap"
          sx={{ width: "100%", height: "100%" }}
        >
          <Grid
            container
            spacing={0}
            size={{ xs: 12, md: 7 }}
            direction="column"
            wrap="nowrap"
            sx={{ flexGrow: { xs: 1, md: 0 }, minHeight: 0 }}
          >
            <Breadcrumbs
              sx={{
                color: "white",
                margin: "1vh",
                fontSize: 22,
                // The icon itself adds about 8px of empty space on each side.
                "& .MuiBreadcrumbs-separator": { marginX: "1.5px" },
              }}
              separator={<NavigateNextIcon fontSize="medium" />}
              aria-label="breadcrumb"
            >
              {breadcrumbs}
            </Breadcrumbs>
            <List sx={fileListStyle}>{renderList(fileList)}</List>
          </Grid>
          <Grid
            container
            spacing={0}
            size={{ xs: 12, md: 4 }}
            direction="column"
            wrap="nowrap"
            sx={{ flexShrink: 0 }}
          >
            <PlayControls moduleInfo={moduleInfo} onPlayNext={onPlayNext} />
            {!signedIn && (
              <Button variant="contained" onClick={() => gapiManager.signIn()}>
                Google Drive Login
              </Button>
            )}
            {signedIn && sharedFolderId !== null && (
              <Button variant="contained" onClick={() => gapiManager.openMyDrive()}>
                My Google Drive
              </Button>
            )}
            <SharedFolderForm />
          </Grid>
        </Grid>
      </header>
    </div>
  );
}

export default Main;
