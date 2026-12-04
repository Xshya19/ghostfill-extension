use std::borrow::Cow;
use wasm_bindgen::prelude::*;

pub const V_VOCAB: usize = 1536;
pub const B_CHAR: usize = 768;
pub const B_CODE_CHAR: usize = 256;

pub const TOK_PAD: u16 = 0;
pub const TOK_CLS: u16 = 1;
pub const TOK_UNK: u16 = 2;
pub const TOK_NUM4: u16 = 3;
pub const TOK_NUM5: u16 = 4;
pub const TOK_NUM6: u16 = 5;
pub const TOK_NUM7_8: u16 = 6;
pub const TOK_NUM_LONG: u16 = 7;
pub const TOK_ALNUM_TOK: u16 = 8;
pub const TOK_PRICE: u16 = 9;

/// Returns true if `c` is an invisible/smuggling Unicode scalar (tags, Hangul fillers, zero-width, bidi, soft-hyphen).
#[inline]
pub fn is_invisible_smuggling_char(c: char) -> bool {
    matches!(
        c,
        '\u{00AD}'
            | '\u{034F}'
            | '\u{061C}'
            | '\u{115F}'
            | '\u{1160}'
            | '\u{180E}'
            | '\u{200B}'..='\u{200F}'
            | '\u{202A}'..='\u{202E}'
            | '\u{2060}'..='\u{2064}'
            | '\u{2066}'..='\u{2069}'
            | '\u{3164}'
            | '\u{FEFF}'
            | '\u{FFA0}'
            | '\u{E0000}'..='\u{E007F}'
    )
}

/// Strips invisible smuggling characters with a zero-allocation fast-path for clean ASCII/Unicode strings.
#[inline]
pub fn strip_invisible_smuggling_chars(s: &str) -> Cow<'_, str> {
    if s.is_ascii() || !s.chars().any(is_invisible_smuggling_char) {
        return Cow::Borrowed(s);
    }
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        if !is_invisible_smuggling_char(c) {
            out.push(c);
        }
    }
    Cow::Owned(out)
}

#[inline]
fn fnv1a_u16(units: &[u16], seed: u32) -> u32 {
    let mut h = seed;
    for &unit in units {
        h ^= unit as u32;
        h = h.wrapping_mul(16777619);
    }
    h
}

#[wasm_bindgen]
pub fn fnv1a_hash(s: &str, seed: Option<u32>) -> u32 {
    let mut h = seed.unwrap_or(2166136261);
    if s.is_ascii() {
        for &b in s.as_bytes() {
            h ^= b as u32;
            h = h.wrapping_mul(16777619);
        }
        return h;
    }
    let cleaned = strip_invisible_smuggling_chars(s);
    for unit in cleaned.encode_utf16() {
        h ^= unit as u32;
        h = h.wrapping_mul(16777619);
    }
    h
}

#[wasm_bindgen]
pub fn shannon_entropy(s: &str) -> f32 {
    let cleaned = strip_invisible_smuggling_chars(s);
    let units: Vec<u16> = cleaned.encode_utf16().collect();
    let len = units.len();
    if len <= 1 {
        return 0.0;
    }
    let mut ent = 0.0f32;
    for (i, &u) in units.iter().enumerate() {
        if units.iter().take(i).any(|&prev| prev == u) {
            continue;
        }
        let count = 1 + units.iter().skip(i + 1).filter(|&&next| next == u).count();
        let p = (count as f32) / (len as f32);
        ent -= p * p.log2();
    }
    ent
}

#[inline]
fn buckets_from_padded_units(padded: &[u16]) -> Vec<u16> {
    if padded.len() <= 3 {
        let b0 = (V_VOCAB as u32) + (fnv1a_u16(padded, 0x9e3779b1) % (B_CHAR as u32));
        return vec![b0 as u16, b0 as u16, b0 as u16];
    }
    let len = padded.len() - 2;
    let step = 1.max(len / 3);
    let b0 = (V_VOCAB as u32) + (fnv1a_u16(&padded[..3], 0x9e3779b1) % (B_CHAR as u32));
    let s1 = (len - 1).min(step);
    let b1 = (V_VOCAB as u32) + (fnv1a_u16(&padded[s1..s1 + 3], 0x9e3779b1) % (B_CHAR as u32));
    let s2 = (len - 1).min(step * 2);
    let b2 = (V_VOCAB as u32) + (fnv1a_u16(&padded[s2..s2 + 3], 0x9e3779b1) % (B_CHAR as u32));
    vec![b0 as u16, b1 as u16, b2 as u16]
}

#[wasm_bindgen]
pub fn char_3gram_buckets(tok: &str) -> Vec<u16> {
    let cleaned = strip_invisible_smuggling_chars(tok);
    if cleaned.is_ascii() && cleaned.len() <= 62 {
        let mut buf = [0u16; 64];
        buf[0] = b'<' as u16;
        for (i, &b) in cleaned.as_bytes().iter().enumerate() {
            buf[i + 1] = b as u16;
        }
        let total_len = cleaned.len() + 2;
        buf[total_len - 1] = b'>' as u16;
        return buckets_from_padded_units(&buf[..total_len]);
    }
    let mut padded = Vec::with_capacity(cleaned.len() + 2);
    padded.push(b'<' as u16);
    padded.extend(cleaned.encode_utf16());
    padded.push(b'>' as u16);
    buckets_from_padded_units(&padded)
}

#[inline]
fn morph_ids_from_units(s: &[u16], meta_units: &[u16]) -> Vec<u16> {
    let h = |sub: &[u16]| -> u16 { (fnv1a_u16(sub, 0x811c9dc5) % (B_CODE_CHAR as u32)) as u16 };
    let g0 = h(&s[..s.len().min(3)]);
    let s_start = 1.min(s.len().saturating_sub(1));
    let s_end = s.len().min(4);
    let g1 = h(&s[s_start..s_end]);
    let g2_start = s.len().saturating_sub(3);
    let g2 = h(&s[g2_start..]);
    let g3 = h(meta_units);
    vec![g0, g1, g2, g3]
}

#[wasm_bindgen]
pub fn extract_code_morph_char_ids(code: &str) -> Vec<u16> {
    let cleaned = strip_invisible_smuggling_chars(code);
    if cleaned.is_ascii() && cleaned.len() <= 62 {
        let bytes = cleaned.as_bytes();
        let n = bytes.len();
        let mut s_buf = [0u16; 64];
        s_buf[0] = b'<' as u16;
        let mut is_numeric = !bytes.is_empty();
        for (i, &b) in bytes.iter().enumerate() {
            if !b.is_ascii_digit() {
                is_numeric = false;
            }
            s_buf[i + 1] = b.to_ascii_lowercase() as u16;
        }
        s_buf[n + 1] = b'>' as u16;

        let type_unit = if is_numeric { b'D' as u16 } else { b'A' as u16 };
        let mut meta_buf = [0u16; 4];
        let meta_len = if n < 10 {
            meta_buf[0] = b'0' as u16 + n as u16;
            meta_buf[1] = b':' as u16;
            meta_buf[2] = type_unit;
            3
        } else {
            meta_buf[0] = b'0' as u16 + (n / 10) as u16;
            meta_buf[1] = b'0' as u16 + (n % 10) as u16;
            meta_buf[2] = b':' as u16;
            meta_buf[3] = type_unit;
            4
        };
        return morph_ids_from_units(&s_buf[..n + 2], &meta_buf[..meta_len]);
    }

    let lowered = cleaned.to_lowercase();
    let mut s = Vec::with_capacity(lowered.len() + 2);
    s.push(b'<' as u16);
    s.extend(lowered.encode_utf16());
    s.push(b'>' as u16);

    let code_u16_len = cleaned.encode_utf16().count();
    let is_numeric = !cleaned.is_empty() && cleaned.chars().all(|c| c.is_ascii_digit());
    let type_char = if is_numeric { 'D' } else { 'A' };
    let meta_str: Vec<u16> = format!("{}:{}", code_u16_len, type_char)
        .encode_utf16()
        .collect();
    morph_ids_from_units(&s, &meta_str)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn handles_multibyte_unicode_without_panicking() {
        let emoji_buckets = char_3gram_buckets("🔐verify🚀");
        assert_eq!(emoji_buckets.len(), 3);
        let cjk_buckets = char_3gram_buckets("認証コード");
        assert_eq!(cjk_buckets.len(), 3);
        let empty_morph = extract_code_morph_char_ids("");
        assert_eq!(empty_morph.len(), 4);
        let accent_morph = extract_code_morph_char_ids("cáfé🔑1");
        assert_eq!(accent_morph.len(), 4);
    }

    #[test]
    fn fnv1a_and_char3gram_stay_in_vocab_range() {
        let buckets = char_3gram_buckets("verification");
        assert!(buckets
            .iter()
            .all(|&b| (b as usize) >= V_VOCAB && (b as usize) < V_VOCAB + B_CHAR));
        assert_eq!(
            fnv1a_hash("482910", None),
            fnv1a_hash("482910", Some(2166136261))
        );
    }

    #[test]
    fn strips_invisible_smuggling_chars_for_hashes_buckets_and_morph_ids() {
        let smuggled_verify = "veri\u{E0069}\u{200B}fy";
        assert_eq!(
            fnv1a_hash(smuggled_verify, None),
            fnv1a_hash("verify", None)
        );
        assert_eq!(
            char_3gram_buckets(smuggled_verify),
            char_3gram_buckets("verify")
        );
        assert_eq!(
            extract_code_morph_char_ids(smuggled_verify),
            extract_code_morph_char_ids("verify")
        );

        let smuggled_verfy = "ver\u{E0069}\u{200B}fy";
        assert_eq!(fnv1a_hash(smuggled_verfy, None), fnv1a_hash("verfy", None));
        assert_eq!(
            char_3gram_buckets(smuggled_verfy),
            char_3gram_buckets("verfy")
        );

        let all_categories =
            "48\u{00AD}\u{034F}\u{061C}\u{115F}\u{1160}\u{180E}\u{200B}\u{200F}\u{202A}\u{202E}\u{2060}\u{2064}\u{2066}\u{2069}\u{3164}\u{FEFF}\u{FFA0}\u{E0000}\u{E007F}2910";
        assert_eq!(
            extract_code_morph_char_ids(all_categories),
            extract_code_morph_char_ids("482910")
        );
        assert_eq!(shannon_entropy(all_categories), shannon_entropy("482910"));

        // Zero-alloc Cow::Borrowed fast-path for clean ASCII & clean non-ASCII
        assert!(matches!(
            strip_invisible_smuggling_chars("verify"),
            Cow::Borrowed("verify")
        ));
        assert!(matches!(
            strip_invisible_smuggling_chars("認証コード"),
            Cow::Borrowed("認証コード")
        ));
        assert!(matches!(
            strip_invisible_smuggling_chars(smuggled_verify),
            Cow::Owned(_)
        ));
    }
}
