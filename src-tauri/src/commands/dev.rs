//! Development switches read from the environment (see README → Development):
//! HOWTOLOL_LIVE=1 polls the game without waiting for the client's game phase,
//! HOWTOLOL_ROSTER=<file.json> supplies the match roster without a League client.

use serde::Serialize;

use crate::error::Result;

#[derive(Serialize)]
pub struct DevOptions {
    live: bool,
    /// The roster file's JSON text.
    roster: Option<String>,
    /// True when portable.txt sits beside the executable (portable .zip build).
    portable: bool,
}

#[tauri::command]
pub fn dev_options() -> Result<DevOptions> {
    let live = std::env::var_os("HOWTOLOL_LIVE").is_some();
    let roster = match std::env::var_os("HOWTOLOL_ROSTER") {
        Some(file) => Some(std::fs::read_to_string(file)?),
        None => None,
    };
    let portable = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|dir| dir.join("portable.txt").is_file()))
        .unwrap_or(false);
    Ok(DevOptions { live, roster, portable })
}
