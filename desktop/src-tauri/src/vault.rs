// Profile PIN vault: policy, salted SHA-256 digests and the escalating
// lockout live here so the desktop app runs the gate inside the Rust core.
//
// PINs are exactly 4 digits — low entropy by design (it is a profile gate,
// not disk encryption). The salt keeps the digest out of the state file and
// the lockout (5 failures, 30 s doubling up to 15 min) slows in-app guessing;
// compare_digest is constant-time.

use crate::random_bytes;
use serde::Serialize;
use sha2::{Digest, Sha256};

pub const PIN_LEN: usize = 4;
pub const PIN_MAX_FAILS: u32 = 5;
pub const PIN_LOCK_BASE_MS: i64 = 30_000;
pub const PIN_LOCK_MAX_MS: i64 = 15 * 60_000;
const SALT_BYTES: usize = 16;

/// 4 ASCII digits, nothing else.
pub fn is_valid_pin(pin: &str) -> bool {
    pin.len() == PIN_LEN && pin.bytes().all(|b| b.is_ascii_digit())
}

/// Lowercase hex SHA-256 of `salt:pin`.
pub fn digest(pin: &str, salt: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(salt.as_bytes());
    hasher.update(b":");
    hasher.update(pin.as_bytes());
    let out = hasher.finalize();
    let mut hex = String::with_capacity(out.len() * 2);
    for byte in out.iter() {
        use std::fmt::Write;
        let _ = write!(hex, "{byte:02x}");
    }
    hex
}

/// Length-independent, constant-time byte comparison.
pub fn compare_digest(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

pub fn new_salt() -> String {
    let mut salt = [0u8; SALT_BYTES];
    random_bytes(&mut salt);
    crate::hex(&salt)
}

/// Cooldown after `fails` consecutive failures (already incremented).
/// Zero until the failure tier is reached, then 30 s doubling: 30 s, 60 s,
/// 120 s, 240 s, 480 s and 900 s (capped) for every further failure.
pub fn lock_ms_for(fails: u32) -> i64 {
    if fails < PIN_MAX_FAILS {
        return 0;
    }
    let tier = (fails - PIN_MAX_FAILS).min(5);
    (PIN_LOCK_BASE_MS << tier).min(PIN_LOCK_MAX_MS)
}

pub fn lock_message(lock_left_ms: i64) -> String {
    let secs = ((lock_left_ms.max(0) + 999) / 1000).max(1);
    format!("Too many wrong attempts. Try again in {secs}s.")
}

#[derive(Serialize)]
pub struct PinRecord {
    pub salt: String,
    pub hash: String,
}

/// Fresh salt + digest for a new PIN. Rejects anything that is not 4 digits.
#[tauri::command]
pub fn pin_make(pin: String) -> Result<PinRecord, String> {
    let value = pin.trim();
    if !is_valid_pin(value) {
        return Err("PIN must be exactly 4 digits.".to_string());
    }
    let salt = new_salt();
    let hash = digest(value, &salt);
    Ok(PinRecord { salt, hash })
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PinVerdict {
    pub ok: bool,
    pub locked: bool,
    pub fails: u32,
    pub lock_until: i64,
    pub wait_ms: i64,
    pub message: String,
}

/// Check a PIN attempt against the stored digest and lockout state.
/// Pure function of its arguments: the caller persists `fails`/`lock_until`.
#[tauri::command]
pub fn pin_check(
    pin: String,
    salt: String,
    expected: String,
    fails: u32,
    lock_until: i64,
    now: i64,
) -> PinVerdict {
    let lock_left = (lock_until - now).max(0);
    if lock_left > 0 {
        return PinVerdict {
            ok: false,
            locked: true,
            fails,
            lock_until,
            wait_ms: lock_left,
            message: lock_message(lock_left),
        };
    }
    if expected.len() != 64 {
        // No digest stored (or corrupted): nothing to check against.
        return PinVerdict {
            ok: true,
            locked: false,
            fails: 0,
            lock_until: 0,
            wait_ms: 0,
            message: String::new(),
        };
    }
    let value = pin.trim();
    let candidate = digest(value, &salt);
    if compare_digest(candidate.as_bytes(), expected.as_bytes()) {
        return PinVerdict {
            ok: true,
            locked: false,
            fails: 0,
            lock_until: 0,
            wait_ms: 0,
            message: String::new(),
        };
    }
    let next_fails = fails.saturating_add(1);
    let wait = lock_ms_for(next_fails);
    let next_lock = if wait > 0 { now + wait } else { 0 };
    let message = if next_lock > now {
        lock_message(next_lock - now)
    } else {
        let left = PIN_MAX_FAILS - (next_fails % PIN_MAX_FAILS);
        format!(
            "Wrong PIN. {left} attempt{} left before a cooldown.",
            if left == 1 { "" } else { "s" }
        )
    };
    PinVerdict {
        ok: false,
        locked: next_lock > now,
        fails: next_fails,
        lock_until: next_lock,
        wait_ms: (next_lock - now).max(0),
        message,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SALT: &str = "00112233445566778899aabbccddeeff";
    const VECTOR: &str = "8ea092a8015b7f4e96d99819caed8bb5ddcd0f636cf2d11aff9a5a3c51cc2ff8";

    #[test]
    fn pin_policy_is_exactly_four_digits() {
        assert!(is_valid_pin("0000"));
        assert!(is_valid_pin("4321"));
        assert!(!is_valid_pin("123"));
        assert!(!is_valid_pin("12345"));
        assert!(!is_valid_pin("12a4"));
        assert!(!is_valid_pin("１２３４"));
        assert!(pin_make("12".to_string()).is_err());
        assert!(pin_make("abcd".to_string()).is_err());
    }

    #[test]
    fn digest_matches_known_vector() {
        assert_eq!(digest("1234", SALT), VECTOR);
        assert_eq!(digest("1234", SALT).len(), 64);
        assert_ne!(digest("1234", "other"), VECTOR);
    }

    #[test]
    fn pin_make_produces_unique_salted_records() {
        let a = pin_make("1234".to_string()).expect("valid pin");
        let b = pin_make("1234".to_string()).expect("valid pin");
        assert_eq!(a.salt.len(), 32);
        assert_eq!(a.hash.len(), 64);
        assert_ne!(a.salt, b.salt);
        assert_ne!(a.hash, b.hash);
        // The returned record verifies.
        let vote = pin_check("1234".into(), a.salt.clone(), a.hash.clone(), 0, 0, 1_000);
        assert!(vote.ok);
    }

    #[test]
    fn lockout_escalates_and_caps() {
        assert_eq!(lock_ms_for(0), 0);
        assert_eq!(lock_ms_for(4), 0);
        assert_eq!(lock_ms_for(5), 30_000);
        assert_eq!(lock_ms_for(6), 60_000);
        assert_eq!(lock_ms_for(7), 120_000);
        assert_eq!(lock_ms_for(8), 240_000);
        assert_eq!(lock_ms_for(9), 480_000);
        assert_eq!(lock_ms_for(10), 900_000);
        assert_eq!(lock_ms_for(50), 900_000);
    }

    #[test]
    fn pin_check_walks_failures_into_lockout_and_back() {
        let (salt, hash) = (SALT.to_string(), VECTOR.to_string());
        let t0 = 1_000_000i64;
        // Four wrong tries: still unlocked, counter climbs, message counts down.
        let mut fails = 0u32;
        let mut lock_until = 0i64;
        for attempt in 1..=4u32 {
            let v = pin_check("0000".into(), salt.clone(), hash.clone(), fails, lock_until, t0);
            assert!(!v.ok && !v.locked);
            assert_eq!(v.fails, attempt);
            assert_eq!(v.lock_until, 0);
            fails = v.fails;
            lock_until = v.lock_until;
        }
        let fourth = pin_check("0000".into(), salt.clone(), hash.clone(), 3, 0, t0);
        assert_eq!(fourth.fails, 4);
        assert!(fourth.message.contains("1 attempt left"));

        // Fifth wrong try locks for 30 s.
        let fifth = pin_check("0000".into(), salt.clone(), hash.clone(), fails, lock_until, t0);
        assert!(!fifth.ok && fifth.locked);
        assert_eq!(fifth.fails, 5);
        assert_eq!(fifth.lock_until, t0 + 30_000);
        assert_eq!(fifth.wait_ms, 30_000);
        assert!(fifth.message.contains("30s"));

        // Even the right PIN is refused while the lock holds.
        let blocked = pin_check("1234".into(), salt.clone(), hash.clone(), fifth.fails, fifth.lock_until, t0 + 10_000);
        assert!(!blocked.ok && blocked.locked);
        assert_eq!(blocked.wait_ms, 20_000);
        assert_eq!(blocked.fails, 5);

        // After the cooldown the right PIN clears the counters.
        let good = pin_check("1234".into(), salt.clone(), hash.clone(), fifth.fails, fifth.lock_until, t0 + 30_001);
        assert!(good.ok && !good.locked);
        assert_eq!(good.fails, 0);
        assert_eq!(good.lock_until, 0);
    }

    #[test]
    fn compare_digest_is_length_safe() {
        assert!(compare_digest(b"abc", b"abc"));
        assert!(!compare_digest(b"abc", b"abd"));
        assert!(!compare_digest(b"abc", b"abcd"));
        assert!(compare_digest(b"", b""));
    }
}
