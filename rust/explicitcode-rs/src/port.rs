//! The Rust port of `src/services/extraction/explicitCode.ts`.
//!
//! Replace each `unimplemented!` with the port of the source function. Return `Err` where
//! the source throws or raises: the caller gets an error there too. After changing a
//! signature, run `rust-anything refresh` to regenerate the bindings. `rust-anything diff` checks
//! behavior against what the source recorded.

#![forbid(unsafe_code)]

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
    if b > q { find(s, b, KINDS) } else { None }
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

/// Port of `extractExplicitVerificationCode` (`src/services/extraction/explicitCode.ts:41`).
pub fn extract_explicit_verification_code(body: String) -> Result<Option<String>, String> {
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
            return Ok(Some(c));
        }
        from = ce;
    }
    Ok(None)
}

/// Port of `isSubjectDomainToken` (`src/services/extraction/explicitCode.ts:61`).
pub fn is_subject_domain_token(code: String, subject: String) -> Result<bool, String> {
    let code: Vec<u16> = code.encode_utf16().map(canon).collect();
    let sub: Vec<u16> = subject.encode_utf16().map(canon).collect();
    let ok = !sub.is_empty() && code.iter().any(|&u| letter(u));
    Ok(ok
        && (0..sub.len()).any(|i| {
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
        }))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn matches_ts_semantics() {
        for (b, w) in [
            ("Your verification code is 482910", Some("482910")),
            ("your code is12", Some("is12")),
            ("your code is 4829. promo", None),
            ("your code is 123456789", None),
            ("your code is 11112", Some("11112")),
        ] {
            assert_eq!(
                extract_explicit_verification_code(b.into()),
                Ok(w.map(String::from))
            );
        }
        for (c, s, w) in [
            ("example", "example.com", true),
            ("example", "myexample.com", false),
            ("+ab", "+ab.com", false),
            ("a\u{00DF}", "A\u{00DF}.com", true),
            ("sms", "\u{017F}ms.com", false),
        ] {
            assert_eq!(is_subject_domain_token(c.into(), s.into()), Ok(w));
        }
    }
}
