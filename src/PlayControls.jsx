import Slider from "@mui/material/Slider";
import Box from "@mui/material/Box";
import { useState, useEffect, useCallback, useEffectEvent, useRef } from "react";
import GapiManager from "./GapiManager";
import PlayerManager from "./PlayerManager";
import PlayOnceIcon from "./PlayOnceIcon";

import { styled } from "@mui/material/styles";
import IconButton from "@mui/material/IconButton";
import Typography from "@mui/material/Typography";
import PlayCircleRoundedIcon from "@mui/icons-material/PlayCircleRounded";
import AllInclusiveIcon from "@mui/icons-material/AllInclusive";
import PauseCircleFilledRoundedIcon from "@mui/icons-material/PauseCircleFilledRounded";
import ShuffleIcon from "@mui/icons-material/Shuffle";
import SkipNextIcon from "@mui/icons-material/SkipNext";
import TrendingFlatIcon from "@mui/icons-material/TrendingFlat";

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

// What happens when a song ends. The button switches to the "following" mode.
const AFTER_SONG = {
  next: { label: "Next", Icon: SkipNextIcon, following: "repeat" },
  repeat: { label: "Repeat", Icon: AllInclusiveIcon, following: "stop" },
  stop: { label: "Stop", Icon: PlayOnceIcon, following: "next" },
};

function ModeButton({ setting, label, Icon, ...props }) {
  return (
    <IconButton
      aria-label={`${setting}: ${label}`}
      title={`${setting}: ${label}`}
      sx={{
        color: mainIconColor,
        "&.Mui-disabled": { color: "grey.700" },
      }}
      {...props}
    >
      <Icon fontSize="large" />
    </IconButton>
  );
}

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

function PlayControls({ moduleInfo, onPlayNext }) {
  const [name, setName] = useState(NO_MODULE_NAME);
  const [error, setError] = useState(null);
  const [paused, setPaused] = useState(true);
  const [currentPosition, setPosition] = useState(0);
  const [duration, setDuration] = useState(NO_MODULE_DURATION);
  const [afterSong, setAfterSong] = useState("next");
  const [isRandom, setIsRandom] = useState(false);
  // The last loaded song, kept to play it again after it ended.
  const loadedModule = useRef(null);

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
        return false;
      }
      loadedModule.current = { moduleInfo, buffer };
      setPaused(false);
      setDuration(playerManager.player.duration());
      setMetadata(moduleInfo.fileName);
      return true;
    },
    []
  );

  const onUnsupported = useEffectEvent((moduleInfo) => {
    showError(unsupportedMessage(moduleInfo));
    // Skip the file, unless the user picked it.
    if (moduleInfo.isAutomatic && afterSong === "next") {
      onPlayNext(isRandom);
    }
  });

  // Plays the last loaded song from memory, without a download.
  const replay = () => {
    const { moduleInfo, buffer } = loadedModule.current;
    afterLoad(moduleInfo, buffer);
  };

  const onSongEnded = useEffectEvent(() => {
    setPaused(true);
    setPosition(0);
    if (afterSong === "next") {
      onPlayNext(isRandom);
    } else if (afterSong === "repeat" && loadedModule.current) {
      // The player repeats by itself, unless repeat was chosen during the
      // fade-out of the song.
      replay();
    }
  });

  useEffect(() => {
    const player = playerManager.player;
    const handler = () => onSongEnded();
    player?.onEnded(handler);
    return () => player?.removeHandler("onEnded", handler);
  }, []);

  useEffect(() => {
    if (moduleInfo && moduleInfo.url) {
      playerManager.player.stop();
      loadedModule.current = null;
      setError(null);
      if (GOOGLE_TYPE.test(moduleInfo.mimeType)) {
        onUnsupported(moduleInfo);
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
              if (!cancelled && !afterLoad(moduleInfo, buffer)) {
                onUnsupported(moduleInfo);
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
    return minutes + ":" + String(seconds).padStart(2, "0");
  };

  const onSliderClick = (value) => {
    setPosition(value);
    playerManager.player.setCurrentTime(value);
  };

  const onAfterSongToggle = () => {
    const mode = AFTER_SONG[afterSong].following;
    setAfterSong(mode);
    playerManager.player.setRepeatCount(mode === "repeat" ? -1 : 0);
  };

  const onPlayToggle = () => {
    if (!playerManager.player.currentPlayingNode) {
      if (loadedModule.current) {
        replay();
        playerManager.player.setCurrentTime(currentPosition);
      }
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
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          position: "relative",
          top: "-20px",
        }}
      >
        <IconButton
          aria-label={paused ? "play" : "pause"}
          onClick={() => onPlayToggle(!paused)}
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
        {/* Out of the flow, so the play button stays centered. */}
        <Box sx={{ position: "absolute", right: 0, display: "flex" }}>
          <ModeButton
            setting="After song"
            label={AFTER_SONG[afterSong].label}
            Icon={AFTER_SONG[afterSong].Icon}
            onClick={onAfterSongToggle}
          />
          <ModeButton
            setting="Play order"
            label={isRandom ? "Random" : "In order"}
            Icon={isRandom ? ShuffleIcon : TrendingFlatIcon}
            disabled={afterSong !== "next"}
            onClick={() => setIsRandom(!isRandom)}
          />
        </Box>
      </Box>
    </div>
  );
}

export default PlayControls;
