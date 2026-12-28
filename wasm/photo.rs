// Kernel for one dedicated CPU worker. The JS side copies RGBA into the
// reservation before processing, and copies the result before the next call.
use std::cell::RefCell;

thread_local! {
    static BUFFER: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

#[no_mangle]
pub extern "C" fn reserve(len: usize) -> *mut u8 {
    assert!(len <= 64 * 1024 * 1024);
    BUFFER.with_borrow_mut(|pixels| {
        pixels.resize(len, 0);
        pixels.as_mut_ptr()
    })
}

// Map the unit square to the four ordered corners of the sheet. Coordinates
// refer to the upright decoded photograph, before teacher redaction.
#[no_mangle]
pub extern "C" fn rectify(
    w: usize,
    h: usize,
    width: usize,
    height: usize,
    contrast: bool,
    x0: f32,
    y0: f32,
    x1: f32,
    y1: f32,
    x2: f32,
    y2: f32,
    x3: f32,
    y3: f32,
) -> usize {
    let a = x1 - x2;
    let b = x3 - x2;
    let c = y1 - y2;
    let d = y3 - y2;
    let det = a * d - b * c;
    if det.abs() < 0.0001 || w < 2 || h < 2 || width < 2 || height < 2 {
        return 0;
    }
    let u = x0 - x1 + x2 - x3;
    let v = y0 - y1 + y2 - y3;
    let g = (u * d - b * v) / det;
    let k = (a * v - u * c) / det;
    BUFFER.with_borrow_mut(|buf| {
        let (src, dst) = buf.split_at_mut(w * h * 4);
        for y in 0..height {
            let t = y as f32 / (height - 1) as f32;
            for x in 0..width {
                let s = x as f32 / (width - 1) as f32;
                let denom = 1.0 + g * s + k * t;
                let sample = |p: f32, q: f32, r: f32, n: usize| {
                    let pos = (p + ((1.0 + g) * q - p) * s + ((1.0 + k) * r - p) * t) / denom;
                    pos.clamp(0., 1.) * (n - 1) as f32
                };
                let px = sample(x0, x1, x3, w);
                let py = sample(y0, y1, y3, h);
                let ix = (px as usize).min(w - 2);
                let iy = (py as usize).min(h - 2);
                let fx = px - ix as f32;
                let fy = py - iy as f32;
                let idx = (iy * w + ix) * 4;
                let out = (y * width + x) * 4;
                for j in 0..3 {
                    let row = |i: usize| src[i + j] as f32 * (1. - fx) + src[i + j + 4] as f32 * fx;
                    dst[out + j] = (row(idx) * (1. - fy) + row(idx + w * 4) * fy + 0.5) as u8;
                }
                dst[out + 3] = 255;
            }
        }
        if contrast {
            adjust_contrast(dst, width, height);
        }
        w * h * 4
    })
}

// Blend with a low-resolution illumination map, retaining coloured annotations
// and fine strokes. Avoid binary thresholding of fractions and minus signs.
fn adjust_contrast(dst: &mut [u8], w: usize, h: usize) {
    const SIDE: usize = 64;
    let cols = w.div_ceil(SIDE);
    let rows = h.div_ceil(SIDE);
    let mut map = vec![0.0f32; cols * rows];
    for y in 0..h {
        for x in 0..w {
            let i = (y * w + x) * 4;
            let lum = (77 * dst[i] as u32 + 150 * dst[i + 1] as u32 + 29 * dst[i + 2] as u32)
                as f32
                / 256.;
            let tile = &mut map[y / SIDE * cols + x / SIDE];
            *tile = tile.max(lum);
        }
    }
    for y in 0..h {
        let py = (y as f32 / SIDE as f32 - 0.5).max(0.);
        let (iy, fy) = (py as usize, py.fract());
        for x in 0..w {
            let px = (x as f32 / SIDE as f32 - 0.5).max(0.);
            let (ix, fx) = (px as usize, px.fract());
            let row = |j: usize| {
                map[j * cols + ix] * (1. - fx) + map[j * cols + (ix + 1).min(cols - 1)] * fx
            };
            let base = row(iy) * (1. - fy) + row((iy + 1).min(rows - 1)) * fy;
            let gain = (249. / base.max(160.)).clamp(1., 1.38);
            let i = (y * w + x) * 4;
            for color in &mut dst[i..i + 3] {
                let light = *color as f32 * gain;
                *color = (light - 0.12 * (255. - light).max(0.) + 0.5).clamp(0., 255.) as u8;
            }
        }
    }
}

#[no_mangle]
pub extern "C" fn redact(w: usize, h: usize, x0: usize, y0: usize, x1: usize, y1: usize) {
    BUFFER.with_borrow_mut(|buf| {
        for y in y0.min(h)..y1.min(h) {
            let start = (y * w + x0.min(w)) * 4;
            let end = (y * w + x1.min(w)) * 4;
            buf[start..end].fill(255);
        }
    });
}

// Run after OCR and before redaction. This changes only the outgoing copy;
// the geometry and the image on which name detection depends stay the same.
#[no_mangle]
pub extern "C" fn enhance(w: usize, h: usize) {
    BUFFER.with_borrow_mut(|buf| {
        let pixels = &mut buf[..w * h * 4];
        let lum: Vec<u8> = pixels
            .chunks_exact(4)
            .map(|p| ((77 * p[0] as u32 + 150 * p[1] as u32 + 29 * p[2] as u32 + 128) >> 8) as u8)
            .collect();
        // A smaller tile follows folds more closely. Distribute any remainder
        // over the whole image to avoid very narrow tiles at the margins.
        let cols = w.div_ceil(24);
        let rows = h.div_ceil(24);
        let map = paper_map(&lum, w, h, cols, rows);
        for y in 0..h {
            let py = ((y as f32 + 0.5) * rows as f32 / h as f32 - 0.5).max(0.);
            let (iy, fy) = (py as usize, py.fract());
            for x in 0..w {
                let px = ((x as f32 + 0.5) * cols as f32 / w as f32 - 0.5).max(0.);
                let (ix, fx) = (px as usize, px.fract());
                let row = |j: usize| {
                    map[j * cols + ix] * (1. - fx) + map[j * cols + (ix + 1).min(cols - 1)] * fx
                };
                let base = row(iy) * (1. - fy) + row((iy + 1).min(rows - 1)) * fy;
                let i = y * w + x;
                let v = lum[i] as f32;
                let delta = base - v;
                // Lift the paper towards off-white, limiting amplification in
                // deep shadows where the background estimate is unreliable.
                let paper = base + (246. - base).clamp(0., (base - 88.).max(0.) * 1.55);
                let gain = (paper / base.max(130.)).clamp(1., 1.19);
                let factor = 0.85 + (gain - 0.85) * ((delta - 3.) / 43.).clamp(0., 1.);
                let rgb = &mut pixels[i * 4..i * 4 + 3];
                let high = rgb[0].max(rgb[1]).max(rgb[2]) as f32;
                let low = rgb[0].min(rgb[1]).min(rgb[2]) as f32;
                let chroma = high - low;
                // Only soften weak, near-neutral, extended lines. Never
                // replace a pixel with the background or threshold the page.
                let ruling = if delta > 5.
                    && delta < 93.
                    && chroma < 44.
                    && x >= 16
                    && x + 16 < w
                    && y >= 16
                    && y + 16 < h
                {
                    line_support(&lum, i, 1, w).max(line_support(&lum, i, w, 1))
                        * ((93. - delta) / 30.).clamp(0., 1.)
                        * ((44. - chroma) / 21.).clamp(0., 1.)
                } else {
                    0.
                };
                let light = paper - delta * factor * (1. - 0.38 * ruling);
                // One bounded shift for all channels preserves their differences.
                let shift = (light - v).max(-low).min(255. - high).round() as i16;
                for channel in rgb {
                    *channel = (*channel as i16 + shift) as u8;
                }
            }
        }
    });
}

// Use the 85th percentile rather than the brightest reflection in a tile.
fn paper_map(lum: &[u8], w: usize, h: usize, cols: usize, rows: usize) -> Vec<f32> {
    let mut map = vec![0.; cols * rows];
    for ty in 0..rows {
        for tx in 0..cols {
            let mut hist = [0usize; 256];
            let (x0, x1) = (tx * w / cols, (tx + 1) * w / cols);
            let (y0, y1) = (ty * h / rows, (ty + 1) * h / rows);
            for y in y0..y1 {
                for &v in &lum[y * w + x0..y * w + x1] {
                    hist[v as usize] += 1;
                }
            }
            let target = (x1 - x0) * (y1 - y0) * 15 / 100;
            let mut n = 0;
            for v in (0..256).rev() {
                n += hist[v];
                if n > target {
                    map[ty * cols + tx] = v as f32;
                    break;
                }
            }
        }
    }
    map
}

// Check both sides over 32 pixels, allowing a one-pixel alignment error.
// At least four samples are needed, so a mark ending here is insufficient.
fn line_support(lum: &[u8], i: usize, along: usize, across: usize) -> f32 {
    let ridge = |j: usize| {
        lum[j - 3 * across]
            .min(lum[j + 3 * across])
            .saturating_sub(lum[j])
    };
    if ridge(i) < 6 {
        return 0.;
    }
    let mut count = 0;
    for j in [
        i - 16 * along,
        i - 10 * along,
        i - 5 * along,
        i + 5 * along,
        i + 10 * along,
        i + 16 * along,
    ] {
        if [j - across, j, j + across]
            .into_iter()
            .any(|q| ridge(q) >= 5 && lum[q].abs_diff(lum[i]) <= 24)
        {
            count += 1;
        }
    }
    ((count as f32 - 3.5) / 2.).clamp(0., 1.)
}
