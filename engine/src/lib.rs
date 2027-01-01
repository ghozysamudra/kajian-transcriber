//! The WebAssembly module of the app: tinyasr's own C API (tinyasr_load, tinyasr_file_*, tinylid_*; see its include/
//! folder), and what the app needs besides it: buffers JavaScript can fill, the raw voice-activity curve, one-shot decoding
//! of a span so two languages can be compared on the same audio, and a correction of Arabic words by what Arabic usually
//! says (phrases.rs, which the patch makes a part of tinyasr).
#![allow(unsafe_code)]

use std::ffi::{CStr, c_char};

pub use tinyasr;
use tinyasr::phrases::Phrases;
use tinyasr::{Models, Vad, VadState};

/// n bytes, 16-byte aligned (audio and model files fit).
#[unsafe(no_mangle)]
pub extern "C" fn kt_alloc(n: usize) -> *mut u8 {
    let l = std::alloc::Layout::from_size_align(n.max(1), 16).unwrap();
    // SAFETY: the layout has a nonzero size.
    unsafe { std::alloc::alloc(l) }
}

/// # Safety
/// p came from kt_alloc(n).
#[unsafe(no_mangle)]
pub unsafe extern "C" fn kt_dealloc(p: *mut u8, n: usize) {
    let l = std::alloc::Layout::from_size_align(n.max(1), 16).unwrap();
    unsafe { std::alloc::dealloc(p, l) }
}

pub struct VoiceActivity {
    vad: Vad,
    state: VadState,
}

/// Silero VAD from its ONNX file; null if it is not one.
///
/// # Safety
/// p points to n bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn kt_vad_new(p: *const u8, n: usize) -> *mut VoiceActivity {
    match Vad::from_onnx(unsafe { std::slice::from_raw_parts(p, n) }) {
        Ok(vad) => Box::into_raw(Box::new(VoiceActivity { vad, state: VadState::new() })),
        Err(_) => std::ptr::null_mut(),
    }
}

/// P(speech) for each whole 512-sample chunk (32 ms at 16 kHz) of pcm, written to out; how many. The state carries over
/// to the next call, so a recording can be fed in pieces that are multiples of 512 samples.
///
/// # Safety
/// v came from kt_vad_new, pcm points to n floats and out to n / 512.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn kt_vad_run(v: *mut VoiceActivity, pcm: *const f32, n: usize, out: *mut f32) -> usize {
    let v = unsafe { &mut *v };
    let pcm = unsafe { std::slice::from_raw_parts(pcm, n) };
    let chunks = pcm.chunks_exact(512);
    let count = chunks.len();
    for (i, c) in chunks.enumerate() {
        let p = v.vad.chunk(&mut v.state, c);
        unsafe { *out.add(i) = p };
    }
    count
}

/// Forget the audio heard so far.
///
/// # Safety
/// v came from kt_vad_new.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn kt_vad_reset(v: *mut VoiceActivity) {
    unsafe { (*v).state = VadState::new() };
}

/// From now on, m corrects its words by what Arabic usually says, and tells of each how usual it is ("lm"). p points to the
/// unpacked phrases.bin of the app. False if it is anything else: m then goes on without it.
///
/// # Safety
/// m came from tinyasr_load and isn't in use; p points to n bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn kt_phrases(m: *mut Models, p: *const u8, n: usize) -> bool {
    let phrases = Phrases::from_bytes(unsafe { std::slice::from_raw_parts(p, n) });
    let known = phrases.is_some();
    unsafe { (*m).set_phrases(phrases) };
    known
}

/// One span (up to ~30 s) decoded as a whole in `lang`: a NUL-terminated JSON array of
/// {"text","start","end","conf"[,"lm"][,"join"]}, or null for an unknown language. Free it with kt_string_free.
///
/// # Safety
/// m came from tinyasr_load, lang is NUL-terminated, pcm points to n floats.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn kt_decode(m: *const Models, lang: *const c_char, pcm: *const f32, n: usize, beam: u32) -> *mut c_char {
    let (m, pcm) = unsafe { (&*m, std::slice::from_raw_parts(pcm, n)) };
    let lang = unsafe { CStr::from_ptr(lang) }.to_str().unwrap_or("");
    let Ok(words) = m.decode(pcm, lang, beam as usize) else {
        return std::ptr::null_mut();
    };
    let json = tinyasr::words_json(&words);
    std::ffi::CString::new(json).map_or(std::ptr::null_mut(), |s| s.into_raw())
}

/// # Safety
/// s came from kt_decode.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn kt_string_free(s: *mut c_char) {
    if !s.is_null() {
        drop(unsafe { std::ffi::CString::from_raw(s) });
    }
}
