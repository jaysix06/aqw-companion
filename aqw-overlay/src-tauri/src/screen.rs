//! Reading the quest window: one snapshot of the game window's area of the screen, read
//! with Windows' own text recognition (offline), only when you press the quest hotkey.
//! The pixels and the text are dropped as soon as the quest is found.

use crate::dock::Rect;

/// One line of text the recognizer found, with its height and top-left corner in pixels
/// of the snapshot (a quest's title is set larger than the text under it).
#[derive(Debug, Clone, PartialEq)]
pub struct Line { pub text: String, pub height: f64, pub left: f64, pub top: f64 }

/// Text in a part of the screen, top to bottom.
#[cfg(windows)]
pub fn read_screen(r: Rect) -> Result<Vec<Line>, String> {
    let (w, h, px) = win::capture(r)?;
    win::ocr(w, h, px)
}

/// Text in an image file (for tests).
#[cfg(windows)]
pub fn read_file(path: &std::path::Path) -> Result<Vec<Line>, String> {
    let (w, h, px) = win::load(path)?;
    win::ocr(w, h, px)
}

/// The main screen, read when no game window can be found.
#[cfg(windows)]
pub fn main_screen() -> Rect {
    use windows::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_CXSCREEN, SM_CYSCREEN};
    let (w, h) = unsafe { (GetSystemMetrics(SM_CXSCREEN), GetSystemMetrics(SM_CYSCREEN)) };
    Rect { left: 0, top: 0, right: w, bottom: h }
}
#[cfg(not(windows))]
pub fn main_screen() -> Rect { Rect { left: 0, top: 0, right: 0, bottom: 0 } }

#[cfg(not(windows))]
pub fn read_screen(_: Rect) -> Result<Vec<Line>, String> { Err("Reading the quest window works on Windows only.".into()) }

/// Doubles an image's size, each pixel into four, so small game text is big enough to read.
pub fn double(w: usize, h: usize, px: &[u8]) -> Vec<u8> {
    let mut out = vec![0u8; w * h * 16];
    let row = w * 8;
    for y in 0..h {
        for x in 0..w {
            let p = &px[(y * w + x) * 4..][..4];
            for (dy, dx) in [(0, 0), (0, 1), (1, 0), (1, 1)] {
                out[(y * 2 + dy) * row + (x * 2 + dx) * 4..][..4].copy_from_slice(p);
            }
        }
    }
    out
}

#[cfg(windows)]
mod win {
    use super::{double, Line, Rect};
    use windows::Graphics::Imaging::{BitmapAlphaMode, BitmapDecoder, BitmapPixelFormat, SoftwareBitmap};
    use windows::Media::Ocr::OcrEngine;
    use windows::Security::Cryptography::CryptographicBuffer;
    use windows::Storage::{FileAccessMode, StorageFile};
    use windows::Storage::Streams::Buffer;
    use windows::Win32::Graphics::Gdi::{
        BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, GetDIBits, ReleaseDC, SelectObject,
        BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, SRCCOPY,
    };
    use windows::Win32::System::WinRT::{RoInitialize, RO_INIT_MULTITHREADED};
    use windows::core::HSTRING;

    fn e(x: windows::core::Error) -> String { x.message().to_string() }

    /// The screen's pixels inside `r`, as top-down BGRA.
    pub fn capture(r: Rect) -> Result<(usize, usize, Vec<u8>), String> {
        let (w, h) = (r.right - r.left, r.bottom - r.top);
        if w < 50 || h < 50 { return Err("The game window is too small to read.".into()); }
        let mut px = vec![0u8; (w * h * 4) as usize];
        unsafe {
            let screen = GetDC(None);
            let mem = CreateCompatibleDC(Some(screen));
            let bmp = CreateCompatibleBitmap(screen, w, h);
            let old = SelectObject(mem, bmp.into());
            let copied = BitBlt(mem, 0, 0, w, h, Some(screen), r.left, r.top, SRCCOPY);
            let mut info = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: w, biHeight: -h, biPlanes: 1, biBitCount: 32,
                    biCompression: BI_RGB.0, ..Default::default()
                },
                ..Default::default()
            };
            let rows = GetDIBits(mem, bmp, 0, h as u32, Some(px.as_mut_ptr() as *mut _), &mut info, DIB_RGB_COLORS);
            SelectObject(mem, old);
            let _ = DeleteObject(bmp.into());
            let _ = DeleteDC(mem);
            ReleaseDC(None, screen);
            copied.map_err(e)?;
            if rows != h { return Err("Couldn't copy the game window from the screen.".into()); }
        }
        Ok((w as usize, h as usize, px))
    }

    /// An image file's pixels, as top-down BGRA.
    pub fn load(path: &std::path::Path) -> Result<(usize, usize, Vec<u8>), String> {
        let _ = unsafe { RoInitialize(RO_INIT_MULTITHREADED) };
        // Windows wants a full path with backslashes here.
        let full = std::path::absolute(path).map_err(|x| x.to_string())?.to_string_lossy().replace('/', "\\");
        let file = StorageFile::GetFileFromPathAsync(&HSTRING::from(full)).map_err(e)?.join().map_err(e)?;
        let stream = file.OpenAsync(FileAccessMode::Read).map_err(e)?.join().map_err(e)?;
        let decoder = BitmapDecoder::CreateAsync(&stream).map_err(e)?.join().map_err(e)?;
        let bmp = decoder.GetSoftwareBitmapAsync().map_err(e)?.join().map_err(e)?;
        let bmp = SoftwareBitmap::ConvertWithAlpha(&bmp, BitmapPixelFormat::Bgra8, BitmapAlphaMode::Ignore).map_err(e)?;
        let (w, h) = (bmp.PixelWidth().map_err(e)? as usize, bmp.PixelHeight().map_err(e)? as usize);
        let buf = Buffer::Create((w * h * 4) as u32).map_err(e)?;
        bmp.CopyToBuffer(&buf).map_err(e)?;
        let mut bytes = windows::core::Array::<u8>::new();
        CryptographicBuffer::CopyToByteArray(&buf, &mut bytes).map_err(e)?;
        Ok((w, h, bytes.to_vec()))
    }

    /// The text in an image, line by line, top to bottom.
    pub fn ocr(w: usize, h: usize, mut px: Vec<u8>) -> Result<Vec<Line>, String> {
        let _ = unsafe { RoInitialize(RO_INIT_MULTITHREADED) };
        for a in px.iter_mut().skip(3).step_by(4) { *a = 255; } // the screen copy has no alpha
        // Game text is small; reading it at twice the size finds far more of it.
        let max = OcrEngine::MaxImageDimension().map_err(e)? as usize;
        let doubled = w * 2 <= max && h * 2 <= max;
        let (w, h, px) = if doubled { (w * 2, h * 2, double(w, h, &px)) } else { (w, h, px) };
        let k = if doubled { 2.0 } else { 1.0 };
        let buf = CryptographicBuffer::CreateFromByteArray(&px).map_err(e)?;
        let bmp = SoftwareBitmap::CreateCopyWithAlphaFromBuffer(&buf, BitmapPixelFormat::Bgra8, w as i32, h as i32, BitmapAlphaMode::Ignore).map_err(e)?;
        let engine = OcrEngine::TryCreateFromUserProfileLanguages()
            .map_err(|_| "Windows has no text recognition for your display language. Add English in Settings > Time & language > Language.".to_string())?;
        let result = engine.RecognizeAsync(&bmp).map_err(e)?.join().map_err(e)?;
        let mut out = vec![];
        for line in result.Lines().map_err(e)? {
            let text = line.Text().map_err(e)?.to_string();
            let boxes: Vec<_> = line.Words().map_err(e)?.into_iter().filter_map(|w| w.BoundingRect().ok()).collect();
            // Measured on the image read: back to screen pixels.
            let height = boxes.iter().map(|r| r.Height as f64).fold(0.0, f64::max) / k;
            let left = boxes.iter().map(|r| r.X as f64).fold(f64::MAX, f64::min) / k;
            let top = boxes.iter().map(|r| r.Y as f64).fold(f64::MAX, f64::min) / k;
            out.push(Line { text, height, left: if boxes.is_empty() { 0.0 } else { left }, top: if boxes.is_empty() { 0.0 } else { top } });
        }
        Ok(out)
    }
}
