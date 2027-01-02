pub const BLANK: u8 = 1;
pub const BREAK: u8 = 1 << 1;
pub const NUL: u8 = 1 << 2;
pub const FLOW: u8 = 1 << 3;
pub const WORD: u8 = 1 << 4;
pub const URI: u8 = 1 << 5;
pub const COLON: u8 = 1 << 6;
pub const MARK_LEAD: u8 = 1 << 7;

pub const BREAKZ: u8 = BREAK | NUL;
pub const BLANKZ: u8 = BLANK | BREAKZ;

pub const BYTE_ORDER_MARK: &str = "\u{feff}";

const fn classes_of(byte: u8) -> u8 {
    match byte {
        b' ' | b'\t' => BLANK,
        b'\n' | b'\r' => BREAK,
        0 => NUL,
        b',' | b'[' | b']' => FLOW | URI,
        b'{' | b'}' => FLOW,
        b'0'..=b'9' | b'a'..=b'z' | b'A'..=b'Z' | b'-' | b'_' => WORD | URI,
        b':' => COLON | URI,
        b'#' | b';' | b'/' | b'?' | b'@' | b'&' | b'=' | b'+' | b'$' | b'.' | b'!' | b'~'
        | b'*' | b'\'' | b'(' | b')' | b'%' => URI,
        0xef => MARK_LEAD,
        _ => 0,
    }
}

static CLASSES: [u8; 256] = {
    let mut classes = [0; 256];
    let mut byte = u8::MIN;
    loop {
        classes[byte as usize] = classes_of(byte);
        if byte == u8::MAX {
            break;
        }
        byte += 1;
    }
    classes
};

#[inline]
pub fn is_in(byte: u8, classes: u8) -> bool {
    CLASSES[usize::from(byte)] & classes != 0
}
