use std::collections::HashSet;
use wasm_bindgen::prelude::*;

const MIN_PASSPHRASE_LENGTH: usize = 15;

const COMMON_BREACHED_TERMS: &[&str] = &[
    "password", "123456", "admin", "letmein", "welcome", "passw0rd", "iloveyou", "changeme",
];

const KEYBOARD_WALK_PATTERNS: &[&str] = &["qwerty", "asdf", "zxcv"];

/// Returns true if `password` contains any common breached term or keyboard walk (case-insensitive).
fn contains_breached_or_walk(password: &str) -> bool {
    let lower = password.to_ascii_lowercase();
    COMMON_BREACHED_TERMS
        .iter()
        .chain(KEYBOARD_WALK_PATTERNS.iter())
        .any(|&term| lower.contains(term))
}

/// Checks whether any 3 consecutive bytes form an ascending sequence without `u8` overflow.
#[inline]
fn has_sequential_bytes(bytes: &[u8]) -> bool {
    bytes
        .windows(3)
        .any(|w| Some(w[1]) == w[0].checked_add(1) && Some(w[2]) == w[0].checked_add(2))
}

#[wasm_bindgen]
pub struct PasswordStrengthResult {
    pub entropy: f64,
    pub score: f64,
    pub is_strong: bool,
}

#[wasm_bindgen]
pub fn calculate_password_strength_fast(password: &str) -> PasswordStrengthResult {
    if password.is_empty() {
        return PasswordStrengthResult {
            entropy: 0.0,
            score: 0.0,
            is_strong: false,
        };
    }

    let chars: Vec<char> = password.chars().collect();
    let char_len = chars.len();

    let mut has_lower = false;
    let mut has_upper = false;
    let mut has_digit = false;
    let mut has_symbol = false;
    let mut has_unicode = false;

    let mut seen_ascii = [false; 128];
    let mut seen_unicode: Option<HashSet<char>> = None;
    let mut unique_count: usize = 0;

    for &c in &chars {
        let code = c as u32;
        if code < 128 {
            let idx = code as usize;
            if !seen_ascii[idx] {
                seen_ascii[idx] = true;
                unique_count += 1;
            }
        } else if seen_unicode.get_or_insert_with(HashSet::new).insert(c) {
            unique_count += 1;
        }

        if c.is_ascii_lowercase() {
            has_lower = true;
        } else if c.is_ascii_uppercase() {
            has_upper = true;
        } else if c.is_ascii_digit() {
            has_digit = true;
        } else if c.is_ascii() {
            has_symbol = true;
        } else {
            has_symbol = true;
            has_unicode = true;
        }
    }

    let mut charset_size = 0.0f64;
    if has_lower {
        charset_size += 26.0;
    }
    if has_upper {
        charset_size += 26.0;
    }
    if has_digit {
        charset_size += 10.0;
    }
    if has_symbol {
        charset_size += 32.0;
    }
    if has_unicode {
        charset_size += 32.0;
    }

    let length = char_len as f64;
    let entropy = length * charset_size.max(1.0).log2();

    let mut score = (entropy / 128.0 * 100.0).min(100.0);

    // Diversity penalty (allow natural letter reuse in long multi-word passphrases)
    let unique_ratio = (unique_count as f64) / length;
    if unique_ratio < 0.25 && unique_count < 8 {
        score -= 30.0;
    } else if unique_ratio < 0.5 && unique_count < 10 {
        score -= 15.0;
    }

    // Repetitive character penalty (e.g. "aaa", "🔐🔐🔐")
    let has_repetitive = chars.windows(3).any(|w| w[0] == w[1] && w[1] == w[2]);
    if has_repetitive {
        score -= 10.0;
    }

    // Sequential characters penalty (e.g. "abc", "123")
    let has_sequential = has_sequential_bytes(password.as_bytes());
    if has_sequential {
        score -= 10.0;
    }

    // NIST SP 800-63B Rev. 4 screening & passphrase alignment
    if contains_breached_or_walk(password) {
        score = (score - 45.0).min(35.0);
    } else if char_len >= MIN_PASSPHRASE_LENGTH
        && !has_repetitive
        && !has_sequential
        && unique_count >= 8
        && (unique_ratio >= 0.4 || unique_count >= 10)
    {
        score = score.max(65.0);
    }

    score = score.clamp(0.0, 100.0);

    PasswordStrengthResult {
        entropy,
        score,
        is_strong: score >= 60.0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn returns_zero_score_for_empty_password() {
        let res = calculate_password_strength_fast("");
        assert_eq!(res.score, 0.0);
        assert!(!res.is_strong);
    }

    #[test]
    fn scores_long_mixed_password_strong_and_penalizes_sequences() {
        let strong = calculate_password_strength_fast("V9#mK2$pLq8!xR4@");
        let seq = calculate_password_strength_fast("abc123aaaaaa");
        assert!(strong.is_strong);
        assert!(strong.score > seq.score);
    }

    #[test]
    fn handles_high_utf8_bytes_and_emoji_passphrases_without_overflow_panic() {
        assert!(!has_sequential_bytes(&[254, 255, 0]));
        assert!(has_sequential_bytes(&[253, 254, 255]));

        let max_scalar_phrase = "🔐\u{10FFFF}🚀\u{10FFFE}🎯🔥💎🌟⚡🎨🎭🎪🎫🎬🏆";
        let res = calculate_password_strength_fast(max_scalar_phrase);
        assert!(res.is_strong);
        assert!(res.score >= 60.0);

        let repeated_emoji = "🔐🔐🔐🔐🔐🔐🔐🔐🔐🔐🔐🔐🔐🔐🔐";
        let rep_res = calculate_password_strength_fast(repeated_emoji);
        assert!(!rep_res.is_strong);
        assert!(rep_res.score < res.score);
    }

    #[test]
    fn screens_common_breached_passwords_and_keyboard_walks() {
        for breached in [
            "password",
            "123456",
            "qwerty",
            "asdf",
            "admin",
            "letmein",
            "welcome",
            "passw0rd",
            "iloveyou",
            "changeme",
            "Password123456!",
            "Qwerty!2025_Secure",
            "Admin@123456789",
        ] {
            let res = calculate_password_strength_fast(breached);
            assert!(
                !res.is_strong && res.score <= 35.0,
                "Expected breached password '{}' to be weak, got score {}",
                breached,
                res.score
            );
        }
    }

    #[test]
    fn accepts_long_lowercase_passphrases_per_nist_rev4() {
        let lowercase_phrase = calculate_password_strength_fast("timberfalconqua");
        assert!(lowercase_phrase.is_strong);
        assert!(lowercase_phrase.score >= 60.0);

        let spaced_phrase = calculate_password_strength_fast("correct horse battery staple");
        assert!(spaced_phrase.is_strong);
        assert!(spaced_phrase.score >= 80.0);
    }
}
