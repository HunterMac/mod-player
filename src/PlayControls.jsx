import Slider from "@mui/material/Slider";
import Box from "@mui/material/Box";
import { useState, useEffect, useCallback } from "react";
import GapiManager from "./GapiManager";
import PlayerManager from "./PlayerManager";

import { styled } from "@mui/material/styles";
import IconButton from "@mui/material/IconButton";
import Typography from "@mui/material/Typography";
import PlayCircleRoundedIcon from "@mui/icons-material/PlayCircleRounded";
import PauseCircleFilledRoundedIcon from "@mui/icons-material/PauseCircleFilledRounded";

const playerManager = PlayerManager.getInstance();
const gapi = GapiManager.getInstance();

const TinyText = styled(Typography)({
  margin: 6,
  fontSize: "1rem",
  opacity: 0.38,
  fontWeight: 500,
  letterSpacing: 0.2,
});

const mainIconColor = "#fff";

const NO_MODULE_NAME = "No module playing";
const NO_MODULE_DURATION = 100;

// Google Docs, Sheets, shortcuts and similar have no content to download.
const GOOGLE_TYPE = /^application\/vnd\.google-apps\./;

// Only types that are certainly not audio. Drive reports many modules as
// application/octet-stream, so an unknown type proves nothing.
const NOT_AUDIO_TYPE =
  /^(image|text|video|font)\/|^application\/(pdf|zip|json|rtf|msword|vnd\.(ms-|openxmlformats-|oasis\.|google-apps\.(?!shortcut|audio)))/;

const unsupportedMessage = ({ fileName, mimeType }) =>
  `File not supported: ${fileName}` +
  (NOT_AUDIO_TYPE.test(mimeType) ? " (not an audio file)" : "");

function PlayControls({ moduleInfo }) {
  const [name, setName] = useState(NO_MODULE_NAME);
  const [error, setError] = useState(null);
  const [paused, setPaused] = useState(true);
  const [currentPosition, setPosition] = useState(0);
  const [duration, setDuration] = useState(NO_MODULE_DURATION);

  const showError = useCallback((message) => {
    setError(message);
    setName(NO_MODULE_NAME);
    setPaused(true);
    setPosition(0);
    setDuration(NO_MODULE_DURATION);
  }, []);

  const afterLoad = useCallback(
    (moduleInfo, buffer) => {
      if (!playerManager.player.play(buffer)) {
        showError(unsupportedMessage(moduleInfo));
        return;
      }
      setPaused(false);
      setDuration(playerManager.player.duration());
      setMetadata(moduleInfo.fileName);
    },
    [showError]
  );

  useEffect(() => {
    if (moduleInfo && moduleInfo.url) {
      playerManager.player.stop();
      setError(null);
      if (GOOGLE_TYPE.test(moduleInfo.mimeType)) {
        showError(unsupportedMessage(moduleInfo));
        return;
      }
      let cancelled = false;
      // Another module may have been selected during the download.
      const onDownloadError = () => {
        if (!cancelled) {
          showError(`Could not download: ${moduleInfo.fileName}`);
        }
      };
      gapi
        .getAuthHeaders()
        .then((headers) => {
          if (cancelled) {
            return;
          }
          playerManager.player.load(
            moduleInfo.url,
            (buffer) => {
              if (!cancelled) {
                afterLoad(moduleInfo, buffer);
              }
            },
            headers,
            onDownloadError
          );
        })
        .catch((error) => {
          console.error("Could not load module", error);
          onDownloadError();
        });
      return () => {
        cancelled = true;
      };
    }
  }, [moduleInfo, afterLoad, showError]);

  useEffect(() => {
    setInterval(() => {
      if (playerManager.player.currentPlayingNode) {
        setPosition(playerManager.player.getCurrentTime());
      }
    }, 500);
  }, []);

  const setMetadata = (name) => {
    const metadata = playerManager.player.metadata();
    var result = "";
    if (metadata["artist"] !== "") {
      result += metadata["artist"] + " : ";
    }
    if (metadata["title"] !== "") {
      result += metadata["title"];
    } else {
      result += name;
    }
    setName(result);
  };

  const formatTime = (timeInSeconds) => {
    const minutes = Math.floor(timeInSeconds / 60);
    const seconds = Math.floor(timeInSeconds % 60);
    return minutes > 0 ? minutes + ":" + seconds : seconds;
  };

  const onSliderClick = (value) => {
    setPosition(value);
    playerManager.player.setCurrentTime(value);
  };

  const onPlayToggle = () => {
    if (!playerManager.player.currentPlayingNode) {
      return;
    }
    setPaused(!paused);
    playerManager.player.togglePause();
  };

  return (
    <div sx={{ marginTop: "260px" }}>
      <Typography
        color={error ? "error.light" : undefined}
        sx={{
          fontSize: 30,
          marginTop: 2,
          marginBottom: 1,
        }}
      >
        {error ?? name}
      </Typography>
      <Slider
        aria-label="time-indicator"
        min={0}
        max={duration}
        value={currentPosition}
        step={0.2}
        onChange={(_, value) => onSliderClick(value)}
      />
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          mt: -2,
        }}
      >
        <TinyText>{formatTime(currentPosition)}</TinyText>
        <TinyText>{formatTime(duration)}</TinyText>
      </Box>
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          mt: -1,
        }}
      ></Box>
      <IconButton
        aria-label={paused ? "play" : "pause"}
        onClick={() => onPlayToggle(!paused)}
        sx={{ position: "relative", top: "-20px" }}
      >
        {paused ? (
          <PlayCircleRoundedIcon
            sx={{ fontSize: "5.5rem" }}
            htmlColor={mainIconColor}
          />
        ) : (
          <PauseCircleFilledRoundedIcon
            sx={{ fontSize: "5.5rem" }}
            htmlColor={mainIconColor}
          />
        )}
      </IconButton>
    </div>
  );
}

export default PlayControls;
