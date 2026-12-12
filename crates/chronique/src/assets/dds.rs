//! Minimal DDS decoder (no external dependency).
//!
//! Decodes the top mip level of a DDS file into an RGBA8 image. Supported:
//! uncompressed masked formats (8/16/24/32 bpp, RGB, luminance, alpha-only),
//! BC1/DXT1, BC2/DXT3, BC3/DXT5, BC4/ATI1, BC5/ATI2, and the DX10 extension
//! header with the matching DXGI formats. BC7 is not supported.

use image::RgbaImage;

const DDS_MAGIC: &[u8; 4] = b"DDS ";
/// Magic (4 bytes) followed by the 124-byte DDS_HEADER.
const HEADER_LEN: usize = 128;
/// Size of the optional DDS_HEADER_DXT10 extension.
const DX10_LEN: usize = 20;
const DDS_HEADER_SIZE: u32 = 124;

const DDSD_PITCH: u32 = 0x8;
const DDPF_ALPHAPIXELS: u32 = 0x1;
const DDPF_ALPHA: u32 = 0x2;
const DDPF_FOURCC: u32 = 0x4;
const DDPF_RGB: u32 = 0x40;
const DDPF_LUMINANCE: u32 = 0x20000;

const TRUNCATED: &str = "données DDS tronquées";

/// One RGBA pixel.
type Pixel = [u8; 4];

/// Which channels an uncompressed pixel carries.
#[derive(Clone, Copy)]
enum Channels {
    /// Red, green, blue (and optionally alpha).
    Rgb,
    /// A single luminance channel copied to R, G and B.
    Gray,
    /// Alpha only; colour is black.
    Alpha,
}

/// Layout of an uncompressed pixel described by bit masks.
#[derive(Clone, Copy)]
struct Masked {
    /// Bytes per pixel (1 to 4).
    bytes: usize,
    r: u32,
    g: u32,
    b: u32,
    /// Alpha mask; 0 means "opaque".
    a: u32,
    channels: Channels,
}

impl Masked {
    /// Converts a raw little-endian pixel value to RGBA8.
    fn pixel(&self, v: u32) -> Pixel {
        match self.channels {
            Channels::Rgb => [
                scale(v, self.r),
                scale(v, self.g),
                scale(v, self.b),
                if self.a == 0 { 255 } else { scale(v, self.a) },
            ],
            Channels::Gray => {
                let l = scale(v, self.r);
                let a = if self.a == 0 { 255 } else { scale(v, self.a) };
                [l, l, l, a]
            }
            Channels::Alpha => [0, 0, 0, scale(v, self.a)],
        }
    }
}

/// Decodes the top mip level of a DDS file to an RGBA8 image.
///
/// Returns an error for a malformed header, a truncated payload, or a
/// format that is not supported (including BC7).
pub fn decode_dds(bytes: &[u8]) -> Result<RgbaImage, String> {
    if bytes.len() < HEADER_LEN || &bytes[0..4] != DDS_MAGIC {
        return Err("fichier DDS invalide (signature absente)".into());
    }
    if u32_at(bytes, 4) != DDS_HEADER_SIZE {
        return Err("en-tête DDS invalide".into());
    }

    let flags = u32_at(bytes, 8);
    let height = u32_at(bytes, 12) as usize;
    let width = u32_at(bytes, 16) as usize;
    let pitch = u32_at(bytes, 20) as usize;
    let pf_flags = u32_at(bytes, 80);
    let fourcc = [bytes[84], bytes[85], bytes[86], bytes[87]];
    let bit_count = u32_at(bytes, 88);
    let masks = [
        u32_at(bytes, 92),
        u32_at(bytes, 96),
        u32_at(bytes, 100),
        u32_at(bytes, 104),
    ];

    if width == 0 || height == 0 {
        return Err("dimensions DDS invalides".into());
    }
    // Row pitch hint for uncompressed data; 0 when the header has no pitch.
    let pitch_hint = if flags & DDSD_PITCH != 0 { pitch } else { 0 };

    if pf_flags & DDPF_FOURCC != 0 && &fourcc == b"DX10" {
        if bytes.len() < HEADER_LEN + DX10_LEN {
            return Err(TRUNCATED.into());
        }
        let dxgi = u32_at(bytes, HEADER_LEN);
        let data = &bytes[HEADER_LEN + DX10_LEN..];
        return decode_dxgi(dxgi, data, width, height, pitch_hint);
    }

    let data = &bytes[HEADER_LEN..];

    if pf_flags & DDPF_FOURCC != 0 {
        return match &fourcc {
            b"DXT1" => decode_blocks(data, width, height, 8, bc1_block),
            b"DXT3" => decode_blocks(data, width, height, 16, bc2_block),
            b"DXT5" => decode_blocks(data, width, height, 16, bc3_block),
            b"ATI1" | b"BC4U" => decode_blocks(data, width, height, 8, bc4_block),
            b"ATI2" | b"BC5U" => decode_blocks(data, width, height, 16, bc5_block),
            _ => Err(format!(
                "format DDS non pris en charge : {}",
                String::from_utf8_lossy(&fourcc)
            )),
        };
    }

    if !matches!(bit_count, 8 | 16 | 24 | 32) {
        return Err(format!(
            "profondeur de pixel DDS non prise en charge : {bit_count} bits"
        ));
    }
    let channels = if pf_flags & DDPF_ALPHA != 0 && pf_flags & DDPF_RGB == 0 {
        Channels::Alpha
    } else if pf_flags & DDPF_LUMINANCE != 0 {
        Channels::Gray
    } else if pf_flags & DDPF_RGB != 0 {
        Channels::Rgb
    } else {
        return Err("format DDS non pris en charge (pixel format inconnu)".into());
    };
    let a = if matches!(channels, Channels::Alpha) || pf_flags & DDPF_ALPHAPIXELS != 0 {
        masks[3]
    } else {
        0
    };
    let layout = Masked {
        bytes: (bit_count / 8) as usize,
        r: masks[0],
        g: masks[1],
        b: masks[2],
        a,
        channels,
    };
    decode_masked(data, width, height, pitch_hint, layout)
}

/// Decodes the data of a file whose DX10 header gives a DXGI format.
fn decode_dxgi(
    dxgi: u32,
    data: &[u8],
    w: usize,
    h: usize,
    pitch_hint: usize,
) -> Result<RgbaImage, String> {
    match dxgi {
        // R8G8B8A8 (typeless, UNORM, UNORM_SRGB): bytes are R, G, B, A.
        27..=29 => decode_masked(
            data,
            w,
            h,
            pitch_hint,
            Masked {
                bytes: 4,
                r: 0x0000_00FF,
                g: 0x0000_FF00,
                b: 0x00FF_0000,
                a: 0xFF00_0000,
                channels: Channels::Rgb,
            },
        ),
        // B8G8R8A8 (typeless, UNORM, UNORM_SRGB): bytes are B, G, R, A.
        90..=91 | 87 => decode_masked(
            data,
            w,
            h,
            pitch_hint,
            Masked {
                bytes: 4,
                r: 0x00FF_0000,
                g: 0x0000_FF00,
                b: 0x0000_00FF,
                a: 0xFF00_0000,
                channels: Channels::Rgb,
            },
        ),
        70..=72 => decode_blocks(data, w, h, 8, bc1_block),
        73..=75 => decode_blocks(data, w, h, 16, bc2_block),
        76..=78 => decode_blocks(data, w, h, 16, bc3_block),
        79..=81 => decode_blocks(data, w, h, 8, bc4_block),
        82..=84 => decode_blocks(data, w, h, 16, bc5_block),
        97..=99 => Err("BC7 non pris en charge".into()),
        other => Err(format!("format DXGI non pris en charge : {other}")),
    }
}

/// Reads one little-endian u32 at `off`. The caller guarantees the bounds.
fn u32_at(b: &[u8], off: usize) -> u32 {
    u32::from_le_bytes([b[off], b[off + 1], b[off + 2], b[off + 3]])
}

/// Reads a little-endian unsigned value of up to 4 bytes.
fn read_le(b: &[u8]) -> u32 {
    b.iter().rev().fold(0u32, |acc, &x| (acc << 8) | x as u32)
}

/// Extracts one channel from a pixel value and scales it to 0..=255.
/// A zero mask gives 0.
fn scale(value: u32, mask: u32) -> u8 {
    if mask == 0 {
        return 0;
    }
    let shift = mask.trailing_zeros();
    let bits = mask.count_ones();
    let v = ((value & mask) >> shift) as u64;
    let max = (1u64 << bits) - 1;
    ((v * 255 + max / 2) / max) as u8
}

/// Builds the RGBA image from a finished pixel buffer.
fn to_image(w: usize, h: usize, out: Vec<u8>) -> Result<RgbaImage, String> {
    RgbaImage::from_raw(w as u32, h as u32, out)
        .ok_or_else(|| "dimensions DDS incohérentes".to_string())
}

/// Decodes an uncompressed image described by bit masks.
fn decode_masked(
    data: &[u8],
    w: usize,
    h: usize,
    pitch_hint: usize,
    layout: Masked,
) -> Result<RgbaImage, String> {
    let row = w * layout.bytes;
    let stride = if pitch_hint >= row { pitch_hint } else { row };
    let need = stride * (h - 1) + row;
    if data.len() < need {
        return Err(TRUNCATED.into());
    }
    let mut out = Vec::with_capacity(w * h * 4);
    for y in 0..h {
        let line = &data[y * stride..y * stride + row];
        for x in 0..w {
            let px = &line[x * layout.bytes..(x + 1) * layout.bytes];
            out.extend_from_slice(&layout.pixel(read_le(px)));
        }
    }
    to_image(w, h, out)
}

/// Decodes a block-compressed image. `decode` turns one block of
/// `block_len` bytes into its 16 pixels (row-major, 4x4).
/// Blocks cover the padded size; only the `w` x `h` area is kept.
fn decode_blocks(
    data: &[u8],
    w: usize,
    h: usize,
    block_len: usize,
    decode: fn(&[u8]) -> [Pixel; 16],
) -> Result<RgbaImage, String> {
    let bw = (w + 3) / 4;
    let bh = (h + 3) / 4;
    if data.len() < bw * bh * block_len {
        return Err(TRUNCATED.into());
    }
    let mut out = vec![0u8; w * h * 4];
    for by in 0..bh {
        for bx in 0..bw {
            let off = (by * bw + bx) * block_len;
            let px = decode(&data[off..off + block_len]);
            for py in 0..4 {
                let y = by * 4 + py;
                if y >= h {
                    break;
                }
                for pxx in 0..4 {
                    let x = bx * 4 + pxx;
                    if x >= w {
                        break;
                    }
                    let dst = (y * w + x) * 4;
                    out[dst..dst + 4].copy_from_slice(&px[py * 4 + pxx]);
                }
            }
        }
    }
    to_image(w, h, out)
}

/// Expands a 5/6-bit channel to 8 bits by bit replication.
fn expand5(v: u32) -> u8 {
    ((v << 3) | (v >> 2)) as u8
}

fn expand6(v: u32) -> u8 {
    ((v << 2) | (v >> 4)) as u8
}

/// Converts an RGB565 colour to RGB888.
fn rgb565(c: u16) -> [u8; 3] {
    let c = c as u32;
    [
        expand5((c >> 11) & 0x1F),
        expand6((c >> 5) & 0x3F),
        expand5(c & 0x1F),
    ]
}

/// Decodes the colour part of a BC1/BC2/BC3 block (8 bytes: two RGB565
/// endpoints and 16 two-bit indices).
///
/// When `force_four` is false and the first endpoint is not greater than the
/// second (BC1 only), the block uses 3 colours and index 3 is transparent.
fn color_block(b: &[u8], force_four: bool) -> [Pixel; 16] {
    let c0 = u16::from_le_bytes([b[0], b[1]]);
    let c1 = u16::from_le_bytes([b[2], b[3]]);
    let idx = u32::from_le_bytes([b[4], b[5], b[6], b[7]]);
    let p0 = rgb565(c0);
    let p1 = rgb565(c1);

    let mut pal = [[0u8; 4]; 4];
    pal[0] = [p0[0], p0[1], p0[2], 255];
    pal[1] = [p1[0], p1[1], p1[2], 255];
    if force_four || c0 > c1 {
        for ch in 0..3 {
            let (a, b) = (p0[ch] as u32, p1[ch] as u32);
            pal[2][ch] = ((2 * a + b) / 3) as u8;
            pal[3][ch] = ((a + 2 * b) / 3) as u8;
        }
        pal[2][3] = 255;
        pal[3][3] = 255;
    } else {
        for ch in 0..3 {
            pal[2][ch] = ((p0[ch] as u32 + p1[ch] as u32) / 2) as u8;
        }
        pal[2][3] = 255;
        pal[3] = [0, 0, 0, 0];
    }

    let mut out = [[0u8; 4]; 16];
    for (i, px) in out.iter_mut().enumerate() {
        *px = pal[((idx >> (2 * i)) & 3) as usize];
    }
    out
}

/// BC1 (DXT1): colour block, with 1-bit alpha when c0 <= c1.
fn bc1_block(b: &[u8]) -> [Pixel; 16] {
    color_block(b, false)
}

/// BC2 (DXT3): 4-bit explicit alpha per pixel, then a 4-colour block.
fn bc2_block(b: &[u8]) -> [Pixel; 16] {
    let mut px = color_block(&b[8..16], true);
    for (i, p) in px.iter_mut().enumerate() {
        let byte = b[i / 2];
        let nibble = if i % 2 == 0 { byte & 0x0F } else { byte >> 4 };
        p[3] = nibble * 17;
    }
    px
}

/// BC3 (DXT5): interpolated alpha block, then a 4-colour block.
fn bc3_block(b: &[u8]) -> [Pixel; 16] {
    let alpha = bc4_values(&b[0..8]);
    let mut px = color_block(&b[8..16], true);
    for (p, a) in px.iter_mut().zip(alpha.iter()) {
        p[3] = *a;
    }
    px
}

/// BC4 (ATI1 / BC4U): one channel, decoded as grey with opaque alpha.
fn bc4_block(b: &[u8]) -> [Pixel; 16] {
    let v = bc4_values(b);
    let mut px = [[0u8; 4]; 16];
    for (p, &x) in px.iter_mut().zip(v.iter()) {
        *p = [x, x, x, 255];
    }
    px
}

/// BC5 (ATI2 / BC5U): two channels (X, Y), decoded as R = X, G = Y, B = 0.
fn bc5_block(b: &[u8]) -> [Pixel; 16] {
    let x = bc4_values(&b[0..8]);
    let y = bc4_values(&b[8..16]);
    let mut px = [[0u8; 4]; 16];
    for i in 0..16 {
        px[i] = [x[i], y[i], 0, 255];
    }
    px
}

/// Decodes one 8-byte interpolated channel (BC3 alpha, BC4): two 8-bit
/// endpoints and 16 three-bit indices.
fn bc4_values(b: &[u8]) -> [u8; 16] {
    let a0 = b[0] as u32;
    let a1 = b[1] as u32;
    let pal: [u32; 8] = if a0 > a1 {
        [
            a0,
            a1,
            (6 * a0 + a1) / 7,
            (5 * a0 + 2 * a1) / 7,
            (4 * a0 + 3 * a1) / 7,
            (3 * a0 + 4 * a1) / 7,
            (2 * a0 + 5 * a1) / 7,
            (a0 + 6 * a1) / 7,
        ]
    } else {
        [
            a0,
            a1,
            (4 * a0 + a1) / 5,
            (3 * a0 + 2 * a1) / 5,
            (2 * a0 + 3 * a1) / 5,
            (a0 + 4 * a1) / 5,
            0,
            255,
        ]
    };
    // 48 index bits, 3 per pixel, least significant bits first.
    let mut bits: u64 = 0;
    for (i, &byte) in b[2..8].iter().enumerate() {
        bits |= (byte as u64) << (8 * i);
    }
    let mut out = [0u8; 16];
    for (i, o) in out.iter_mut().enumerate() {
        *o = pal[((bits >> (3 * i)) & 7) as usize] as u8;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn push_u32(v: &mut Vec<u8>, x: u32) {
        v.extend_from_slice(&x.to_le_bytes());
    }

    /// Builds a 128-byte DDS header (magic included) with one mip level.
    fn header(w: u32, h: u32, pf_flags: u32, fourcc: &[u8; 4], bit_count: u32, masks: [u32; 4]) -> Vec<u8> {
        let mut v = Vec::new();
        v.extend_from_slice(b"DDS ");
        push_u32(&mut v, 124); // dwSize
        push_u32(&mut v, 0x1 | 0x2 | 0x4 | 0x1000); // CAPS | HEIGHT | WIDTH | PIXELFORMAT
        push_u32(&mut v, h);
        push_u32(&mut v, w);
        push_u32(&mut v, 0); // pitch
        push_u32(&mut v, 0); // depth
        push_u32(&mut v, 1); // mip map count
        for _ in 0..11 {
            push_u32(&mut v, 0); // reserved
        }
        // DDS_PIXELFORMAT
        push_u32(&mut v, 32);
        push_u32(&mut v, pf_flags);
        v.extend_from_slice(fourcc);
        push_u32(&mut v, bit_count);
        for m in masks {
            push_u32(&mut v, m);
        }
        push_u32(&mut v, 0x1000); // dwCaps
        push_u32(&mut v, 0); // dwCaps2
        push_u32(&mut v, 0); // dwCaps3
        push_u32(&mut v, 0); // dwCaps4
        push_u32(&mut v, 0); // dwReserved2
        assert_eq!(v.len(), HEADER_LEN);
        v
    }

    fn px(img: &RgbaImage, x: u32, y: u32) -> [u8; 4] {
        img.get_pixel(x, y).0
    }

    #[test]
    fn uncompressed_bgra_2x2() {
        let mut bytes = header(
            2,
            2,
            0x1 | 0x40, // ALPHAPIXELS | RGB
            b"\0\0\0\0",
            32,
            [0x00FF_0000, 0x0000_FF00, 0x0000_00FF, 0xFF00_0000],
        );
        // Pixels stored as B, G, R, A.
        bytes.extend_from_slice(&[10, 20, 30, 255]); // (0,0)
        bytes.extend_from_slice(&[0, 0, 255, 128]); // (1,0)
        bytes.extend_from_slice(&[0, 255, 0, 255]); // (0,1)
        bytes.extend_from_slice(&[255, 255, 255, 0]); // (1,1)

        let img = decode_dds(&bytes).expect("BGRA decode");
        assert_eq!(img.dimensions(), (2, 2));
        assert_eq!(px(&img, 0, 0), [30, 20, 10, 255]);
        assert_eq!(px(&img, 1, 0), [255, 0, 0, 128]);
        assert_eq!(px(&img, 0, 1), [0, 255, 0, 255]);
        assert_eq!(px(&img, 1, 1), [255, 255, 255, 0]);
    }

    #[test]
    fn dxt1_4x4_known_colours() {
        let mut bytes = header(4, 4, 0x4, b"DXT1", 0, [0; 4]);
        // c0 = pure red (0xF800), c1 = pure blue (0x001F): c0 > c1, 4 colours.
        bytes.extend_from_slice(&[0x00, 0xF8, 0x1F, 0x00]);
        // Indices: pixel 0 -> 0, pixel 1 -> 1, pixel 2 -> 2, pixel 3 -> 3, rest 0.
        bytes.extend_from_slice(&[0xE4, 0x00, 0x00, 0x00]);

        let img = decode_dds(&bytes).expect("DXT1 decode");
        assert_eq!(img.dimensions(), (4, 4));
        assert_eq!(px(&img, 0, 0), [255, 0, 0, 255]);
        assert_eq!(px(&img, 1, 0), [0, 0, 255, 255]);
        assert_eq!(px(&img, 2, 0), [170, 0, 85, 255]);
        assert_eq!(px(&img, 3, 0), [85, 0, 170, 255]);
        assert_eq!(px(&img, 0, 3), [255, 0, 0, 255]);
    }

    #[test]
    fn dxt1_via_dx10_header() {
        let mut bytes = header(4, 4, 0x4, b"DX10", 0, [0; 4]);
        push_u32(&mut bytes, 71); // DXGI_FORMAT_BC1_UNORM
        push_u32(&mut bytes, 3); // resource dimension: texture 2D
        push_u32(&mut bytes, 0); // misc flag
        push_u32(&mut bytes, 1); // array size
        push_u32(&mut bytes, 0); // misc flags 2
        bytes.extend_from_slice(&[0x00, 0xF8, 0x1F, 0x00, 0xE4, 0x00, 0x00, 0x00]);

        let img = decode_dds(&bytes).expect("DX10 BC1 decode");
        assert_eq!(px(&img, 1, 0), [0, 0, 255, 255]);
    }

    #[test]
    fn dxt5_alpha_and_colour() {
        let mut bytes = header(4, 4, 0x4, b"DXT5", 0, [0; 4]);
        // Alpha endpoints a0 = 255 > a1 = 0; pixel 1 uses index 1 (= a1 = 0).
        bytes.extend_from_slice(&[255, 0, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00]);
        // Colour block identical to the DXT1 test.
        bytes.extend_from_slice(&[0x00, 0xF8, 0x1F, 0x00, 0xE4, 0x00, 0x00, 0x00]);

        let img = decode_dds(&bytes).expect("DXT5 decode");
        assert_eq!(px(&img, 0, 0), [255, 0, 0, 255]);
        assert_eq!(px(&img, 1, 0), [0, 0, 255, 0]);
        assert_eq!(px(&img, 2, 0), [170, 0, 85, 255]);
    }

    #[test]
    fn crops_non_multiple_of_four() {
        let mut bytes = header(2, 2, 0x4, b"DXT1", 0, [0; 4]);
        bytes.extend_from_slice(&[0x00, 0xF8, 0x1F, 0x00, 0xE4, 0x00, 0x00, 0x00]);
        let img = decode_dds(&bytes).expect("2x2 DXT1 decode");
        assert_eq!(img.dimensions(), (2, 2));
        assert_eq!(px(&img, 1, 0), [0, 0, 255, 255]);
    }
}
