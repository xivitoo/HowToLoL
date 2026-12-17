//! A background thread for the visible widget. A borderless game can take the top of the
//! z-order back, so the widget re-asserts it every KEEP_ON_TOP. While clicks pass through, the
//! widget receives no mouse events at all, so the cursor position is sent to it instead and it
//! shows the item name under the cursor itself; a press on its move button is caught here too
//! and toggles move mode (in the main window). In move mode the thread drags the widget: it
//! follows the cursor while the left button is held, which needs neither focus nor the system's
//! move loop, so it works over a running game.

use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::window::overlay::{self, Overlay, OverlayState};
use crate::window::win32;

const TICK: Duration = Duration::from_millis(50);
/// Move mode, or the cursor over the widget: fast enough for smooth dragging and to catch a
/// short click on the move button.
const FAST_TICK: Duration = Duration::from_millis(8);
const KEEP_ON_TOP: Duration = Duration::from_millis(1500);

#[derive(Clone, Serialize)]
struct Cursor {
    inside: bool,
    x: f64,
    y: f64,
}

#[derive(Clone, Serialize)]
struct Click {
    x: f64,
    y: f64,
}

/// Whether a point of the window (physical pixels) is on the move button.
fn on_button(state: &OverlayState, (x, y): (i32, i32), scale: f64) -> bool {
    let [bx, by, bw, bh] = state.button;
    let (x, y) = (x as f64 / scale, y as f64 / scale);
    bw > 0.0 && x >= bx && x < bx + bw && y >= by && y < by + bh
}

pub fn spawn(app: AppHandle) {
    std::thread::spawn(move || {
        let mut tick = TICK;
        let mut on_top = Instant::now();
        let mut was_inside = false;
        // The last cursor position sent, so the fast tick sends only moves.
        let mut sent: Option<(i32, i32)> = None;
        let mut was_pressed = false;
        // Where the widget was grabbed, relative to its top-left corner.
        let mut grip: Option<(i32, i32)> = None;
        loop {
            std::thread::sleep(tick);
            let state = app.state::<Overlay>().state();
            tick = if state.visible && (state.interactive || was_inside) { FAST_TICK } else { TICK };
            let Ok(window) = overlay::window(&app) else { continue };
            if !state.visible {
                was_inside = false;
                was_pressed = false;
                sent = None;
                grip = None;
                if win32::is_visible(&window) {
                    win32::hide(&window);
                    let _ = window.hide();
                }
                continue;
            }
            if on_top.elapsed() >= KEEP_ON_TOP {
                on_top = Instant::now();
                win32::keep_on_top(&window);
            }
            // Physical pixels per CSS pixel of the widget's page.
            let scale = window.scale_factor().unwrap_or(1.0) * state.scale;
            let pressed = win32::left_button_down();
            let new_press = pressed && !was_pressed;
            was_pressed = pressed;
            let inside = win32::cursor_inside(&window);
            if new_press && inside.is_some_and(|at| on_button(&state, at, scale)) {
                grip = None;
                let _ = app.emit_to("main", "overlay://move-button", ());
                continue;
            }
            if state.interactive {
                grip = match grip {
                    Some(at) if pressed => {
                        win32::move_to_cursor(&window, at);
                        Some(at)
                    }
                    // A new press on the widget, above its own controls.
                    None if new_press => inside.filter(|&(_, y)| (y as f64) < state.drag_height * scale),
                    _ => None,
                };
                continue;
            }
            grip = None;
            if new_press {
                if let Some((x, y)) = inside {
                    let click = Click { x: x as f64 / scale, y: y as f64 / scale };
                    let _ = app.emit_to(overlay::LABEL, "overlay://click", click);
                }
            }
            match inside {
                Some(at) if sent == Some(at) => {}
                Some((x, y)) => {
                    was_inside = true;
                    sent = Some((x, y));
                    let cursor = Cursor { inside: true, x: x as f64 / scale, y: y as f64 / scale };
                    let _ = app.emit_to(overlay::LABEL, "overlay://cursor", cursor);
                }
                None if was_inside => {
                    was_inside = false;
                    sent = None;
                    let _ = app.emit_to(overlay::LABEL, "overlay://cursor", Cursor { inside: false, x: 0.0, y: 0.0 });
                }
                None => {}
            }
        }
    });
}
