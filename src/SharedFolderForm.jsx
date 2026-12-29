import { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import GapiManager from "./GapiManager";

const gapiManager = GapiManager.getInstance();

// The page is dark but uses the light theme, so set the colors here.
const fieldStyle = {
  "& .MuiInputBase-input": { color: "white" },
  "& .MuiInputLabel-root:not(.Mui-error)": { color: "grey.400" },
  "& .MuiOutlinedInput-root:not(.Mui-error) .MuiOutlinedInput-notchedOutline": {
    borderColor: "grey.600",
  },
  "& .MuiInputLabel-root.Mui-error, & .MuiFormHelperText-root.Mui-error": {
    color: "error.light",
  },
};

function SharedFolderForm() {
  const [link, setLink] = useState("");
  const [error, setError] = useState(null);

  useEffect(() => {
    const onError = () =>
      setError('Could not open the folder. Is it shared with "Anyone with the link"?');
    const onSuccess = () => setError(null);
    window.addEventListener("sharedFolderError", onError);
    window.addEventListener("googleFileListLoad", onSuccess);
    return () => {
      window.removeEventListener("sharedFolderError", onError);
      window.removeEventListener("googleFileListLoad", onSuccess);
    };
  }, []);

  const onSubmit = (event) => {
    event.preventDefault();
    if (gapiManager.openSharedFolder(link)) {
      setLink("");
      setError(null);
    } else {
      setError("This is not a Google Drive folder link");
    }
  };

  return (
    <Box
      component="form"
      onSubmit={onSubmit}
      sx={{ display: "flex", alignItems: "flex-start", gap: 1, marginTop: 2 }}
    >
      <TextField
        fullWidth
        size="small"
        label="Shared Google Drive folder link"
        value={link}
        onChange={(event) => setLink(event.target.value)}
        error={error !== null}
        helperText={error}
        sx={fieldStyle}
      />
      <Button type="submit" variant="outlined" sx={{ height: 40 }}>
        Open
      </Button>
    </Box>
  );
}

export default SharedFolderForm;
