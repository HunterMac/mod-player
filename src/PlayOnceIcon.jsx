import { createSvgIcon } from "@mui/material/utils";

// A play triangle with a "1" cut out, so the page background shows through.
const PlayOnceIcon = createSvgIcon(
  <path
    fillRule="evenodd"
    d="M5 3v18l15-9zM9 9.3h2.2v5.4H9v-3.2l-1.5.5v-1.8z"
  />,
  "PlayOnce"
);

export default PlayOnceIcon;
