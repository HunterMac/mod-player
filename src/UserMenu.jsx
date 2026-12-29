import { useState } from "react";
import IconButton from "@mui/material/IconButton";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import AccountCircleIcon from "@mui/icons-material/AccountCircle";

function UserMenu({ onSignOut }) {
  const [anchorEl, setAnchorEl] = useState(null);
  const open = anchorEl !== null;

  return (
    <>
      <IconButton
        aria-label="user menu"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(event) => setAnchorEl(event.currentTarget)}
        sx={{ position: "fixed", top: 8, right: 8, zIndex: 1, color: "white" }}
      >
        <AccountCircleIcon />
      </IconButton>
      <Menu anchorEl={anchorEl} open={open} onClose={() => setAnchorEl(null)}>
        <MenuItem onClick={onSignOut}>Sign out</MenuItem>
      </Menu>
    </>
  );
}

export default UserMenu;
