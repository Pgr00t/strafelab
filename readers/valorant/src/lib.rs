//! Turns a Valorant replay into the few things Strafelab needs.
//!
//! The browser calls `alloc`, writes the file there, then calls `read`. The answer is one block:
//! total length, JSON length, JSON, padding to 4 bytes, then the movement columns (see `Movement`).

mod collect;

use collect::Collector;
use serde::Serialize;
use vrfkit::{ReadOptions, ReplayEvent, ReplayReader, ValidationVerdict};

#[derive(Serialize)]
#[serde(untagged)]
enum Answer {
    Match(Box<collect::Report>),
    Error { error: String },
}

/// Memory for the caller to write into. `read` takes it back.
#[unsafe(no_mangle)]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; len].into_boxed_slice()).cast()
}

/// # Safety
/// `ptr` must come from `alloc(len)` and must not be used afterwards.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn read(ptr: *mut u8, len: usize) -> *const u8 {
    let file = unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len)) };
    let (answer, movement) = match read_replay(&file) {
        Ok((report, movement)) => (Answer::Match(Box::new(report)), movement),
        Err(error) => (Answer::Error { error }, Vec::new()),
    };
    drop(file);

    let mut json = serde_json::to_vec(&answer).expect("plain data always serialises");
    json.resize(json.len().next_multiple_of(4), b' ');
    let total = 8 + json.len() + movement.len();
    let mut out = Vec::with_capacity(total);
    out.extend_from_slice(&(total as u32).to_le_bytes());
    out.extend_from_slice(&(json.len() as u32).to_le_bytes());
    out.extend_from_slice(&json);
    out.extend_from_slice(&movement);
    // The page copies the answer and then drops the whole module, so this is never freed.
    Box::leak(out.into_boxed_slice()).as_ptr()
}

fn read_replay(file: &[u8]) -> Result<(collect::Report, Vec<u8>), String> {
    let mut collector = Collector::default();
    let options = ReadOptions::default().with_movement_wire(true);
    let summary = ReplayReader::new()
        .read_with_options(file, options, |event| {
            match event {
                ReplayEvent::Records(batch) => collector.records(&batch),
                ReplayEvent::ContainerEvent(chunk) => collector.event(&chunk),
                _ => {}
            }
            Ok::<(), std::convert::Infallible>(())
        })
        .map_err(|e| e.to_string())?;
    if summary.block_verdict() != ValidationVerdict::Passed {
        return Err("parts of the replay could not be decoded".into());
    }
    Ok(collector.finish(&summary))
}
