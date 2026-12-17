use wasm_bindgen::prelude::*;

const QUALS: &str = "verification/security/confirmation/authentication/login/signin/sign-in/sign in/onetime/one-time/one time";
const KINDS: &str = "code/otp/passcode/pin";
const PROMO: &str = "promo/coupon/discount/voucher/referral/checkout";

fn letter(u: u16) -> bool {
    u < 128 && (u as u8).is_ascii_alphabetic()
}

fn word(u: u16) -> bool {
    u < 128 && ((u as u8).is_ascii_alphanumeric() || u == 0x5F)
}

fn ws(u: u16) -> bool {
    u == 0xFEFF || u != 0x85 && char::from_u32(u32::from(u)).is_some_and(char::is_whitespace)
}

fn canon(u: u16) -> u16 {
    let c = char::from_u32(u32::from(u)).unwrap_or('\0');
    let mut it = c.to_uppercase();
    match (it.next(), it.next()) {
        (Some(f), None) if f.len_utf16() == 1 && (u < 128 || f as u32 >= 128) => f as u32 as u16,
        _ => u,
    }
}

fn lit(s: &[u16], p: usize, w: &str) -> bool {
    p + w.len() <= s.len()
        && w.bytes()
            .zip(&s[p..])
            .all(|(c, &u)| u == c as u16 || c.is_ascii_lowercase() && u == (c - 32) as u16)
}

fn skip_ws(s: &[u16], p: usize) -> usize {
    p + s[p..].iter().take_while(|&&u| ws(u)).count()
}

fn find(s: &[u16], p: usize, a: &str) -> Option<usize> {
    a.split('/').find(|w| lit(s, p, w)).map(|w| p + w.len())
}

fn qk(s: &[u16], a: usize) -> Option<usize> {
    let q = find(s, a, QUALS)?;
    let b = skip_ws(s, q);
    if b > q {
        find(s, b, KINDS)
    } else {
        None
    }
}

fn label(s: &[u16], p: usize) -> Option<usize> {
    if !lit(s, p, "your") {
        return qk(s, p);
    }
    let a = skip_ws(s, p + 4);
    if a == p + 4 {
        None
    } else {
        qk(s, a).or_else(|| find(s, a, KINDS))
    }
}

fn sep(u: u16) -> bool {
    matches!(u, 0x3A | 0x3D | 0x23 | 0x2D | 0x2013 | 0x2014)
}

fn cand(s: &[u16], start: usize) -> Option<usize> {
    let n = s[start..]
        .iter()
        .take_while(|&&u| word(u) && u != 95)
        .count();
    (4..=10).contains(&n).then_some(start + n)
}

fn suffix(s: &[u16], end: usize) -> Option<(usize, usize)> {
    let p = skip_ws(s, end);
    let at = |p: usize| skip_ws(s, p + usize::from(s.get(p).is_some_and(|&u| sep(u))));
    let hit = |q: usize| cand(s, q).map(|e| (q, e));
    let is = lit(s, p, "is");
    let q = at(if is { skip_ws(s, p + 2) } else { p });
    hit(q).or_else(|| is.then(|| hit(at(p))).flatten())
}

fn two_digits(c: &str) -> bool {
    c.split(['\n', '\r', '\u{2028}', '\u{2029}'])
        .any(|l| l.bytes().filter(u8::is_ascii_digit).count() >= 2)
}

fn trivial(c: &str) -> bool {
    let b = c.as_bytes();
    b.len() >= 4
        && b.iter().all(u8::is_ascii_digit)
        && (b.iter().all(|&x| x == b[0])
            || b[..4] == [b[0], b[0] + 1, b[0] + 2, b[0] + 3]
            || b[..4] == [b[0], b[0] - 1, b[0] - 2, b[0] - 3])
}

fn valid(c: &str) -> bool {
    let b = c.as_bytes();
    let letters = b.iter().any(u8::is_ascii_alphabetic);
    b.iter().any(u8::is_ascii_digit)
        && (!letters || b.iter().any(u8::is_ascii_uppercase) || two_digits(c))
        && (letters || c.encode_utf16().count() <= 8)
        && !trivial(c)
}

fn promo(s: &[u16]) -> bool {
    (0..s.len()).any(|i| {
        s[i] == 0x25 && lit(s, skip_ws(s, i + 1), "off")
            || (i == 0 || !word(s[i - 1]))
                && PROMO
                    .split('/')
                    .any(|w| lit(s, i, w) && s.get(i + w.len()).is_none_or(|&u| !word(u)))
    })
}

fn promo_context(text: &str) -> bool {
    let units: Vec<u16> = text.encode_utf16().collect();
    promo(&units)
}

fn extract_impl(body: &str) -> Option<String> {
    let s: Vec<u16> = body.encode_utf16().take(20_000).collect();
    let mut from = 0;
    while let Some((start, cs, ce)) = (from..s.len()).find_map(|start| {
        if start > 0 && word(s[start - 1]) {
            return None;
        }
        let (cs, ce) = suffix(&s, label(&s, start)?)?;
        Some((start, cs, ce))
    }) {
        let c = String::from_utf16_lossy(&s[cs..ce]);
        let near = &s[start.saturating_sub(50)..(ce + 50).min(s.len())];
        if valid(&c) && !promo(near) {
            return Some(c);
        }
        from = ce;
    }
    None
}

fn subject_impl(code: &str, subject: &str) -> bool {
    let code: Vec<u16> = code.encode_utf16().map(canon).collect();
    let sub: Vec<u16> = subject.encode_utf16().map(canon).collect();
    let ok = !sub.is_empty() && code.iter().any(|&u| letter(u));
    ok && (0..sub.len()).any(|i| {
        let dot = i + code.len();
        dot < sub.len()
            && (i > 0 && word(sub[i - 1])) != word(sub[i])
            && sub[i..dot] == code[..]
            && sub[dot] == 0x2E
            && {
                let e = dot + 1;
                let run = sub[e..].iter().take_while(|&&u| letter(u)).count();
                run >= 2 && sub.get(e + run).is_none_or(|&u| !word(u))
            }
    })
}

#[wasm_bindgen]
pub fn is_valid_explicit_code(candidate: &str, context: &str) -> bool {
    valid(candidate) && !promo_context(context)
}

#[wasm_bindgen]
pub fn is_subject_domain_token(code: &str, subject: &str) -> bool {
    subject_impl(code, subject)
}

#[wasm_bindgen]
pub fn extract_explicit_verification_code(body: &str) -> Option<String> {
    extract_impl(body)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn subject_domain_token_matches_ts_boundaries() {
        assert!(is_subject_domain_token("example", "example.com"));
        assert!(!is_subject_domain_token("example", "myexample.com"));
        assert!(!is_subject_domain_token("example", "xexample.com"));
        assert!(!is_subject_domain_token("example", "example.com1"));
        assert!(!is_subject_domain_token("example", "example.com_"));
        assert!(is_subject_domain_token("example", "example.com\u{00E9}"));
        assert!(is_subject_domain_token("example", "\u{00E9}example.com"));
        assert!(is_subject_domain_token("example", "example.co"));
        assert!(!is_subject_domain_token("example", "example.c"));
        assert!(is_subject_domain_token("x", "x.iox"));
        assert!(!is_subject_domain_token("x", "x.ab1"));
        assert!(!is_subject_domain_token("x", "_x.io"));
        assert!(is_subject_domain_token("x", "\u{00E9}x.io"));
        assert!(!is_subject_domain_token("+ab", "+ab.com"));
        assert!(is_subject_domain_token("+ab", "x+ab.com"));
        assert!(!is_subject_domain_token("-ab", "-ab.com"));
        assert!(is_subject_domain_token(
            "example",
            "xexample.com example.io"
        ));
        assert!(is_subject_domain_token("EXAMPLE", "example.com"));
        assert!(is_subject_domain_token("tax", "tax.gov.au"));
        assert!(!is_subject_domain_token("tax", "tax.gov_"));
        assert!(is_subject_domain_token("tax", "tax.go-v"));
        assert!(is_subject_domain_token("C++", "C++.com"));
        assert!(is_subject_domain_token("node.js", "node.js.com"));
        assert!(!is_subject_domain_token("node.js", "node.jsx.com"));
        assert!(is_subject_domain_token("a\nb", "a\nb.com"));
        assert!(is_subject_domain_token("a", "a.com\n"));
        assert!(!is_subject_domain_token("a", "a.comx1"));
        assert!(is_subject_domain_token("a", "a.com\u{00E9}"));
        assert!(!is_subject_domain_token("", "example.com"));
        assert!(!is_subject_domain_token("example", ""));
    }

    #[test]
    fn subject_domain_token_uses_non_unicode_case_folding() {
        assert!(!is_subject_domain_token("sms", "\u{017F}ms.com"));
        assert!(!is_subject_domain_token("kelvin", "\u{212A}elvin.com"));
        assert!(!is_subject_domain_token("inbox", "\u{0131}nbox.com"));
        assert!(!is_subject_domain_token("inbox", "\u{0130}nbox.com"));
        assert!(!is_subject_domain_token("\u{0130}", "\u{0130}.com"));
        assert!(!is_subject_domain_token("a\u{00DF}", "A\u{1E9E}.com"));
        assert!(is_subject_domain_token("a\u{00DF}", "A\u{00DF}.com"));
        assert!(!is_subject_domain_token("\u{00DF}", "\u{00DF}.com"));
        assert!(!is_subject_domain_token("straSse", "stra\u{00DF}e.com"));
        assert!(!is_subject_domain_token("a\u{10428}", "A\u{10400}.com"));
        assert!(!is_subject_domain_token("\u{03C3}", "\u{03C2}.com"));
        assert!(is_subject_domain_token("a\u{03C3}", "A\u{03C2}.com"));
    }

    #[test]
    fn extracts_labeled_codes_and_validates_candidates() {
        assert_eq!(
            extract_explicit_verification_code("Your verification code is 482910"),
            Some("482910".to_string())
        );
        assert_eq!(
            extract_explicit_verification_code("Your code is ab12CD"),
            Some("ab12CD".to_string())
        );
        assert_eq!(
            extract_explicit_verification_code("your code is 4829-1234"),
            Some("4829".to_string())
        );
        assert_eq!(
            extract_explicit_verification_code("your code is12"),
            Some("is12".to_string())
        );
        assert_eq!(
            extract_explicit_verification_code("your code is123"),
            Some("is123".to_string())
        );
        assert_eq!(
            extract_explicit_verification_code("your code isis1234"),
            Some("is1234".to_string())
        );
        assert_eq!(
            extract_explicit_verification_code("your code isab12"),
            Some("ab12".to_string())
        );
        assert_eq!(
            extract_explicit_verification_code("your code is: 4829"),
            Some("4829".to_string())
        );
        assert_eq!(
            extract_explicit_verification_code("your code is: 123"),
            None
        );
        assert_eq!(
            extract_explicit_verification_code("your code is is 1234"),
            None
        );
        assert_eq!(
            extract_explicit_verification_code("Verification code4829"),
            Some("4829".to_string())
        );
        assert_eq!(
            extract_explicit_verification_code("your code\u{0085}is\u{0085}4829"),
            None
        );
        assert_eq!(
            extract_explicit_verification_code("your\u{feff}code is 4829"),
            Some("4829".to_string())
        );
        assert_eq!(
            extract_explicit_verification_code("\u{00E9}your code is 4829"),
            Some("4829".to_string())
        );
        assert_eq!(
            extract_explicit_verification_code("_your code is 4829"),
            None
        );
        assert_eq!(
            extract_explicit_verification_code("your code is 4829 and your code is 6844"),
            Some("4829".to_string())
        );
    }

    #[test]
    fn rejects_invalid_candidates_and_continues_scanning() {
        assert_eq!(
            extract_explicit_verification_code("your code is abcd1"),
            None
        );
        assert_eq!(
            extract_explicit_verification_code("your code is abcd1 your code is 123456"),
            None
        );
        assert_eq!(
            extract_explicit_verification_code("your code is abcd1 your code is 4829"),
            Some("4829".to_string())
        );
        assert_eq!(
            extract_explicit_verification_code("your code is 123456789"),
            None
        );
        assert_eq!(
            extract_explicit_verification_code("your code is 246813579"),
            None
        );
        assert_eq!(
            extract_explicit_verification_code("your code is 48291357"),
            Some("48291357".to_string())
        );
        assert_eq!(
            extract_explicit_verification_code("your code is 11112"),
            Some("11112".to_string())
        );
        assert_eq!(
            extract_explicit_verification_code("your code is 1112"),
            Some("1112".to_string())
        );
        for trivial in [
            "1111", "00000", "1234", "01234", "4321", "9876", "23456", "12345678",
        ] {
            assert_eq!(
                extract_explicit_verification_code(&format!("your code is {trivial}")),
                None,
                "{trivial}"
            );
        }
        assert_eq!(
            extract_explicit_verification_code("your code is 1122"),
            Some("1122".to_string())
        );
        assert_eq!(
            extract_explicit_verification_code("your code is 2344"),
            Some("2344".to_string())
        );
        assert_eq!(
            extract_explicit_verification_code("your code is 4829_1234"),
            Some("4829".to_string())
        );
        assert_eq!(
            extract_explicit_verification_code("Your code is 4829. 1122"),
            Some("4829".to_string())
        );
    }

    #[test]
    fn promo_context_uses_word_boundaries() {
        assert_eq!(
            extract_explicit_verification_code("Your code is 4829. promo"),
            None
        );
        assert_eq!(
            extract_explicit_verification_code("Your code is 4829. promo-code"),
            None
        );
        assert_eq!(
            extract_explicit_verification_code("Your code is 4829 promotion"),
            Some("4829".to_string())
        );
        assert_eq!(
            extract_explicit_verification_code("Your code is 4829. Coupons available"),
            Some("4829".to_string())
        );
        assert_eq!(
            extract_explicit_verification_code("Your code is 4829. discounts"),
            Some("4829".to_string())
        );
        assert_eq!(
            extract_explicit_verification_code("Your code is 4829. promo_code"),
            Some("4829".to_string())
        );
        assert_eq!(
            extract_explicit_verification_code("Your code is 4829. xpromo y"),
            Some("4829".to_string())
        );
        assert_eq!(
            extract_explicit_verification_code("Your code is 4829. checkout"),
            None
        );
        assert_eq!(
            extract_explicit_verification_code("Your code is 4829. 20% off"),
            None
        );
        assert_eq!(
            extract_explicit_verification_code("Your code is 4829. 20%off"),
            None
        );
        assert_eq!(
            extract_explicit_verification_code("Your code is 4829. 20% office"),
            None
        );
        assert_eq!(
            extract_explicit_verification_code("Your code is 4829. 20% of"),
            Some("4829".to_string())
        );
        assert_eq!(
            extract_explicit_verification_code("Your code is 4829. 20%\toff"),
            None
        );
        assert_eq!(
            extract_explicit_verification_code("Your code is 4829. 20%\u{feff}off"),
            None
        );
        assert_eq!(
            extract_explicit_verification_code("Your code is 4829. 20%\u{0085}off"),
            Some("4829".to_string())
        );
        assert_eq!(
            extract_explicit_verification_code("Your code is 4829. 20%\u{180e}off"),
            Some("4829".to_string())
        );
        assert!(!promo_context("xpromo"));
        assert!(promo_context("PROMO"));
        assert!(promo_context("promo-code"));
        assert!(!promo_context("promo_code"));
        assert!(promo_context("promo\u{00E9}"));
        assert!(promo_context("20% off"));
        assert!(!promo_context("20% of"));
    }

    #[test]
    fn valid_explicit_code_matches_ts_helper() {
        assert!(is_valid_explicit_code("4829", ""));
        assert!(is_valid_explicit_code("123", ""));
        assert!(is_valid_explicit_code("12", ""));
        assert!(is_valid_explicit_code("Ab1", ""));
        assert!(is_valid_explicit_code("ab12", ""));
        assert!(is_valid_explicit_code("1234a", ""));
        assert!(is_valid_explicit_code("11112", ""));
        assert!(!is_valid_explicit_code("1111", ""));
        assert!(is_valid_explicit_code("1234ab", ""));
        assert!(is_valid_explicit_code("abcd1x2\n3", ""));
        assert!(!is_valid_explicit_code("abcd1\n2", ""));
        assert!(!is_valid_explicit_code("abcd1", ""));
        assert!(!is_valid_explicit_code("4829", "promo"));
        assert!(!is_valid_explicit_code("4829", "promo-code"));
        assert!(is_valid_explicit_code("4829", "promotion"));
        assert!(is_valid_explicit_code("4829", "20% of"));
        assert!(!is_valid_explicit_code("4829", "20% off"));
        assert!(!is_valid_explicit_code("4829", "20% office"));
        assert!(!is_valid_explicit_code("0000", ""));
        assert!(!is_valid_explicit_code("01234", ""));
        assert!(!is_valid_explicit_code("246813579", ""));
        assert!(!is_valid_explicit_code("abcd1", ""));
        assert!(is_valid_explicit_code("\u{1F600}\u{1F600}1234", ""));
        assert!(!is_valid_explicit_code(
            "\u{1F600}\u{1F600}\u{1F600}1234",
            ""
        ));
    }

    #[test]
    fn slice_and_windows_use_utf16_units() {
        let prefix = "\u{1F600}".repeat(10_000);
        assert_eq!(prefix.encode_utf16().count(), 20_000);
        assert_eq!(
            extract_explicit_verification_code(&format!("{prefix}your code is 4829")),
            None
        );
        let prefix_in = format!("{}-", "\u{1F600}".repeat(9_991));
        assert_eq!(prefix_in.encode_utf16().count(), 19_983);
        assert_eq!(
            extract_explicit_verification_code(&format!("{prefix_in}your code is 4829")),
            Some("4829".to_string())
        );
        assert_eq!(
            extract_explicit_verification_code(&format!("{prefix_in}your code is 48291EXTRA")),
            Some("4829".to_string())
        );
        let split = format!(
            "{}-{}{}",
            "\u{1F600}".repeat(9_991),
            "\u{1F600}",
            "your code is 4829"
        );
        assert_eq!(extract_explicit_verification_code(&split), None);
    }
}
