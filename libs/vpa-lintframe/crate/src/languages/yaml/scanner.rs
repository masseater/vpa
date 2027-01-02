use std::collections::VecDeque;

use bumpalo::Bump;
use bumpalo::collections::String as ArenaString;
use memchr::{memchr3, memmem};

use super::bytes::{
    BLANK, BLANKZ, BREAK, BREAKZ, BYTE_ORDER_MARK, COLON, FLOW, MARK_LEAD, URI, WORD, is_in,
};
use super::depth::{MAX_DEPTH, TOO_DEEP};
use crate::languages::data::Style;

const MAX_SIMPLE_KEY: usize = 1024;
pub const MISPLACED_MARK: &str = "a byte order mark must not appear inside a document";

#[derive(Debug, Clone, Copy, Default)]
pub struct Mark {
    pub byte: usize,
    pub column: usize,
    pub line: usize,
    pub line_start: usize,
    pub row: usize,
    pub row_start: usize,
}

impl Mark {
    #[must_use]
    pub const fn after_one_byte(self) -> Self {
        Self {
            byte: self.byte + 1,
            column: self.column + 1,
            ..self
        }
    }
}

#[derive(Debug)]
pub struct ScanError {
    pub at: Mark,
    pub info: &'static str,
}

pub type Scan<T = ()> = Result<T, ScanError>;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TokenKind<'t> {
    StreamEnd,
    VersionDirective,
    TagDirective { handle: &'t str, prefix: &'t str },
    ReservedDirective,
    DocumentStart,
    DocumentEnd,
    ByteOrderMark,
    BlockSequenceStart,
    BlockMappingStart,
    BlockEnd,
    FlowSequenceStart,
    FlowSequenceEnd,
    FlowMappingStart,
    FlowMappingEnd,
    BlockEntry,
    FlowEntry,
    Key,
    Value,
    Alias(&'t str),
    Anchor(&'t str),
    Tag { handle: &'t str, suffix: &'t str },
    Scalar { style: Style, text: &'t str },
}

#[derive(Debug, Clone, Copy)]
pub struct Token<'t> {
    pub kind: TokenKind<'t>,
    pub at: Mark,
    pub end: usize,
}

#[derive(Clone, Copy)]
struct SimpleKey {
    required: bool,
    number: usize,
    at: Mark,
}

struct Indent {
    column: isize,
    needs_block_end: bool,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Pair {
    Never,
    Possible,
    Inside,
}

struct FlowLevel {
    outer_key: Option<SimpleKey>,
    mapping: bool,
    pair: Pair,
}

#[derive(Default)]
struct Blanks {
    tab: bool,
    space: bool,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Chomping {
    Strip,
    Clip,
    Keep,
}

struct Spelling<'t> {
    source: &'t str,
    from: usize,
    kept: ArenaString<'t>,
}

impl<'t> Spelling<'t> {
    fn keep(&mut self, to: usize) {
        self.kept.push_str(&self.source[self.from..to]);
        self.from = to;
    }

    fn fold(&mut self, breaks: usize) {
        if breaks == 0 {
            self.kept.push(' ');
        } else {
            push_breaks(&mut self.kept, breaks);
        }
    }

    fn finish(mut self, to: usize) -> &'t str {
        if self.kept.is_empty() {
            return &self.source[self.from..to];
        }
        self.keep(to);
        self.kept.into_bump_str()
    }
}

fn push_breaks(text: &mut ArenaString<'_>, count: usize) {
    text.extend(std::iter::repeat_n('\n', count));
}

const fn error<T>(at: Mark, info: &'static str) -> Scan<T> {
    Err(ScanError { at, info })
}

fn is_tag_byte(byte: u8) -> bool {
    is_in(byte, URI) && !is_in(byte, FLOW) && byte != b'!'
}

fn hex_value(byte: u8) -> Option<u32> {
    char::from(byte).to_digit(16)
}

const fn encoded_length(lead: u8) -> Option<usize> {
    match lead.leading_ones() {
        0 => Some(1),
        length @ 2..=4 => Some(length as usize),
        _ => None,
    }
}

pub struct Scanner<'t> {
    text: &'t str,
    source: &'t [u8],
    arena: &'t Bump,
    is_ascii: bool,
    first_mark: Option<usize>,
    at: Mark,
    queue: VecDeque<Token<'t>>,
    taken: usize,
    key_allowed: bool,
    leading: bool,
    key: Option<SimpleKey>,
    indents: Vec<Indent>,
    flows: Vec<FlowLevel>,
    adjacent: Option<usize>,
    interrupted: Option<Mark>,
}

impl<'t> Scanner<'t> {
    pub fn new(text: &'t str, arena: &'t Bump) -> Self {
        let source = text.as_bytes();
        Self {
            text,
            source,
            arena,
            is_ascii: source.is_ascii(),
            first_mark: memmem::find(source, BYTE_ORDER_MARK.as_bytes()),
            at: Mark {
                line: 1,
                ..Mark::default()
            },
            queue: VecDeque::new(),
            taken: 0,
            key_allowed: true,
            leading: true,
            key: None,
            indents: Vec::new(),
            flows: Vec::new(),
            adjacent: None,
            interrupted: None,
        }
    }

    pub fn take(&mut self) -> Scan<Token<'t>> {
        loop {
            self.drop_stale_key()?;
            if !self.awaits_key()
                && let Some(token) = self.queue.pop_front()
            {
                self.taken += 1;
                return Ok(token);
            }
            self.fetch()?;
        }
    }

    #[inline]
    fn byte_at(&self, index: usize) -> u8 {
        self.source.get(index).copied().unwrap_or(0)
    }

    #[inline]
    fn peek(&self) -> u8 {
        self.byte_at(self.at.byte)
    }

    #[inline]
    fn peek_at(&self, ahead: usize) -> u8 {
        self.byte_at(self.at.byte + ahead)
    }

    #[inline]
    fn next_is(&self, classes: u8) -> bool {
        is_in(self.peek(), classes)
    }

    const fn column(&self) -> isize {
        self.at.column.cast_signed()
    }

    #[inline]
    fn indent(&self) -> isize {
        self.indents.last().map_or(-1, |indent| indent.column)
    }

    const fn in_flow(&self) -> bool {
        !self.flows.is_empty()
    }

    fn is_mark(&self, index: usize) -> bool {
        self.first_mark.is_some_and(|first| first <= index)
            && self.source[index..].starts_with(BYTE_ORDER_MARK.as_bytes())
    }

    fn at_mark(&self) -> bool {
        self.is_mark(self.at.byte)
    }

    fn at_marker(&self, spelled: &[u8]) -> bool {
        self.source[self.at.byte..].starts_with(spelled) && is_in(self.peek_at(3), BLANKZ)
    }

    fn at_document_marker(&self) -> bool {
        self.at_marker(b"---") || self.at_marker(b"...")
    }

    fn is_adjacent(&self) -> bool {
        self.adjacent == Some(self.at.byte)
    }

    fn ends_word(&self, after: u8) -> bool {
        is_in(after, BLANKZ) || (self.in_flow() && is_in(after, FLOW))
    }

    fn can_be_plain(&self) -> bool {
        match self.peek() {
            b':' => !self.ends_word(self.peek_at(1)),
            byte if self.in_flow() && is_in(byte, FLOW) => false,
            _ => !self.at_mark(),
        }
    }

    fn move_to(&mut self, byte: usize) {
        let passed = &self.source[self.at.byte..byte];
        self.at.column += if self.is_ascii {
            passed.len()
        } else {
            passed.iter().filter(|byte| **byte & 0xc0 != 0x80).count()
        };
        self.at.byte = byte;
    }

    const fn skip_ascii(&mut self, count: usize) {
        self.at.byte += count;
        self.at.column += count;
    }

    const fn take_ascii(&mut self, count: usize) {
        self.skip_ascii(count);
        self.leading = false;
    }

    fn skip_break(&mut self) {
        let returns = self.peek() == b'\r';
        let feeds = !returns || self.peek_at(1) == b'\n';
        self.at.byte += if returns && feeds { 2 } else { 1 };
        self.at.column = 0;
        self.at.line += 1;
        self.at.line_start = self.at.byte;
        if feeds {
            self.at.row += 1;
            self.at.row_start = self.at.byte;
        }
        self.leading = true;
    }

    fn run_of(&self, classes: u8) -> usize {
        self.source[self.at.byte..]
            .iter()
            .take_while(|byte| is_in(**byte, classes))
            .count()
    }

    fn end_before(&self, classes: u8) -> usize {
        let mut end = self.at.byte;
        while let Some(skipped) = self.source[end..]
            .iter()
            .position(|byte| is_in(*byte, classes | MARK_LEAD))
        {
            end += skipped;
            let stops = match self.source[end] {
                b':' => self.ends_word(self.byte_at(end + 1)),
                0xef => self.is_mark(end),
                _ => true,
            };
            if stops {
                return end;
            }
            end += 1;
        }
        self.source.len()
    }

    fn line_end(&self) -> usize {
        let rest = &self.source[self.at.byte..];
        let end = memchr3(b'\n', b'\r', 0, rest).unwrap_or(rest.len());
        let mark = self
            .first_mark
            .and_then(|_| memmem::find(&rest[..end], BYTE_ORDER_MARK.as_bytes()));
        self.at.byte + mark.unwrap_or(end)
    }

    fn skip_comment(&mut self) {
        self.move_to(self.line_end());
    }

    fn push(&mut self, kind: TokenKind<'t>, at: Mark) {
        self.push_until(kind, at, at.byte);
    }

    fn push_until(&mut self, kind: TokenKind<'t>, at: Mark, end: usize) {
        self.queue.push_back(Token { kind, at, end });
    }

    fn insert(&mut self, number: usize, kind: TokenKind<'t>, at: Mark) {
        let end = at.byte;
        self.queue
            .insert(number - self.taken, Token { kind, at, end });
    }

    fn spelling(&self) -> Spelling<'t> {
        Spelling {
            source: self.text,
            from: self.at.byte,
            kept: ArenaString::new_in(self.arena),
        }
    }

    fn awaits_key(&self) -> bool {
        self.flows
            .iter()
            .filter_map(|level| level.outer_key.as_ref())
            .chain(self.key.as_ref())
            .any(|key| key.number == self.taken)
    }

    const fn drop_stale_key(&mut self) -> Scan {
        if let Some(key) = &self.key
            && !self.in_flow()
            && (key.at.line < self.at.line || key.at.column + MAX_SIMPLE_KEY < self.at.column)
        {
            if key.required {
                return error(self.at, "simple key expect ':'");
            }
            self.key = None;
        }
        Ok(())
    }

    fn save_key(&mut self) {
        if !self.key_allowed {
            return;
        }
        let opens_line = |indent: &Indent| {
            indent.needs_block_end && indent.column == self.column() && !self.in_flow()
        };
        self.key = Some(SimpleKey {
            required: self.indents.last().is_some_and(opens_line),
            number: self.taken + self.queue.len(),
            at: self.at,
        });
    }

    fn drop_key(&mut self) -> Scan {
        if self.key.take().is_some_and(|key| key.required) {
            return error(self.at, "simple key expected");
        }
        Ok(())
    }

    fn fetch(&mut self) -> Scan {
        self.skip_to_next_token()?;
        self.drop_stale_key()?;
        self.unroll_indent(self.column());
        if self.at.byte == self.source.len() {
            return self.fetch_stream_end();
        }
        if self.at_mark() {
            return self.fetch_byte_order_mark();
        }
        if self.at.column == 0 {
            if self.peek() == b'%' {
                return self.fetch_directive();
            }
            if self.at_marker(b"---") {
                return self.fetch_document_marker(TokenKind::DocumentStart);
            }
            if self.at_marker(b"...") {
                self.fetch_document_marker(TokenKind::DocumentEnd)?;
                self.skip_to_line_end()?;
                if self.next_is(BREAKZ) {
                    return Ok(());
                }
                return error(self.at, "invalid content after document end marker");
            }
        }
        let after = self.peek_at(1);
        match self.peek() {
            0 => error(self.at, "found unprintable character"),
            b'[' => self.fetch_flow_start(TokenKind::FlowSequenceStart),
            b'{' => self.fetch_flow_start(TokenKind::FlowMappingStart),
            b']' => self.fetch_flow_end(TokenKind::FlowSequenceEnd),
            b'}' => self.fetch_flow_end(TokenKind::FlowMappingEnd),
            b',' => self.fetch_flow_entry(),
            b'-' if is_in(after, BLANKZ) => self.fetch_block_entry(),
            b'?' if is_in(after, BLANKZ) => self.fetch_key(),
            b':' if is_in(after, BLANKZ) => self.fetch_value(),
            b':' if self.in_flow() && (is_in(after, FLOW) || self.is_adjacent()) => {
                self.fetch_flow_value(after)
            }
            b'*' => self.fetch_anchor(TokenKind::Alias),
            b'&' => self.fetch_anchor(TokenKind::Anchor),
            b'!' => self.fetch_tag(),
            b'|' if !self.in_flow() => self.fetch_block_scalar(Style::Literal),
            b'>' if !self.in_flow() => self.fetch_block_scalar(Style::Folded),
            b'\'' => self.fetch_quoted(Style::SingleQuoted),
            b'"' => self.fetch_quoted(Style::DoubleQuoted),
            b'%' => error(self.at, "unexpected character: `%'"),
            b'@' => error(self.at, "unexpected character: `@'"),
            b'`' => error(self.at, "unexpected character: ``'"),
            _ => self.fetch_plain(),
        }
    }

    fn skip_to_next_token(&mut self) -> Scan {
        loop {
            match self.peek() {
                b'\t' if self.leading && self.column() < self.indent() => {
                    self.skip_to_line_end()?;
                    if !self.next_is(BREAKZ) {
                        return error(
                            self.at,
                            "tabs disallowed within this context (block indentation)",
                        );
                    }
                }
                b' ' | b'\t' => self.skip_ascii(1),
                b'\n' | b'\r' => {
                    self.skip_break();
                    self.key_allowed |= !self.in_flow();
                }
                b'#' => self.skip_comment(),
                _ => break,
            }
        }
        if let Some(comment) = self.interrupted.take()
            && !self.in_flow()
            && self.at.line == comment.line + 1
            && self.column() > self.indent()
            && self.peek() != 0
            && !self.at_document_marker()
            && self.can_be_plain()
        {
            return error(comment, "comment intercepting the multiline text");
        }
        Ok(())
    }

    fn skip_separation(&mut self) -> Scan {
        let mut is_separated = false;
        loop {
            match self.peek() {
                b' ' => self.skip_ascii(1),
                b'\n' | b'\r' => self.skip_break(),
                b'#' => {
                    self.skip_comment();
                    continue;
                }
                _ => break,
            }
            is_separated = true;
        }
        if is_separated || self.at.byte == self.source.len() {
            return Ok(());
        }
        error(self.at, "expected whitespace")
    }

    fn skip_to_line_end(&mut self) -> Scan<Blanks> {
        let mut blanks = Blanks::default();
        loop {
            match self.peek() {
                b' ' => blanks.space = true,
                b'\t' => blanks.tab = true,
                _ => break,
            }
            self.skip_ascii(1);
        }
        if self.peek() == b'#' {
            if !blanks.tab && !blanks.space {
                return error(
                    self.at,
                    "comments must be separated from other tokens by whitespace",
                );
            }
            self.skip_comment();
        }
        if self.at_mark() {
            return error(self.at, MISPLACED_MARK);
        }
        Ok(blanks)
    }

    fn fetch_stream_end(&mut self) -> Scan {
        if self.at.column != 0 {
            self.at.column = 0;
            self.at.line += 1;
            self.at.line_start = self.at.byte;
        }
        let outer = self
            .flows
            .iter_mut()
            .filter_map(|level| level.outer_key.take());
        if outer.chain(self.key.take()).any(|key| key.required) {
            return error(self.at, "simple key expected");
        }
        self.unroll_indent(-1);
        self.key_allowed = false;
        self.push(TokenKind::StreamEnd, self.at);
        Ok(())
    }

    fn fetch_byte_order_mark(&mut self) -> Scan {
        if self.at.column != 0 || self.in_flow() {
            return error(self.at, MISPLACED_MARK);
        }
        self.unroll_indent(-1);
        self.drop_key()?;
        self.push(TokenKind::ByteOrderMark, self.at);
        self.at.byte += BYTE_ORDER_MARK.len();
        self.at.line_start = self.at.byte;
        self.key_allowed = true;
        Ok(())
    }

    fn fetch_document_marker(&mut self, kind: TokenKind<'t>) -> Scan {
        self.unroll_indent(-1);
        self.drop_key()?;
        self.key_allowed = false;
        self.push(kind, self.at);
        self.take_ascii(3);
        Ok(())
    }

    fn fetch_directive(&mut self) -> Scan {
        self.unroll_indent(-1);
        self.drop_key()?;
        self.key_allowed = false;
        let start = self.at;
        self.take_ascii(1);
        let name = self.at;
        self.move_to(self.end_before(BLANKZ));
        if self.at.byte == name.byte {
            return error(
                name,
                "while scanning a directive, could not find expected directive name",
            );
        }
        if !self.next_is(BLANKZ) {
            return error(
                name,
                "while scanning a directive, found unexpected non-alphabetical character",
            );
        }
        let kind = match &self.text[name.byte..self.at.byte] {
            "YAML" => self.scan_version(start)?,
            "TAG" => self.scan_tag_directive(start)?,
            _ => self.scan_reserved_directive(),
        };
        self.skip_to_line_end()?;
        if !self.next_is(BREAKZ) {
            return error(
                start,
                "while scanning a directive, did not find expected comment or line break",
            );
        }
        if self.next_is(BREAK) {
            self.skip_break();
        }
        self.push(kind, start);
        Ok(())
    }

    fn scan_reserved_directive(&mut self) -> TokenKind<'t> {
        while self.next_is(BLANK) {
            self.skip_ascii(self.run_of(BLANK));
            self.move_to(self.end_before(BLANKZ));
        }
        TokenKind::ReservedDirective
    }

    fn scan_version(&mut self, start: Mark) -> Scan<TokenKind<'t>> {
        self.skip_ascii(self.run_of(BLANK));
        self.skip_version_number(start)?;
        if self.peek() != b'.' {
            return error(
                start,
                "while scanning a YAML directive, did not find expected digit or '.' character",
            );
        }
        self.take_ascii(1);
        self.skip_version_number(start)?;
        Ok(TokenKind::VersionDirective)
    }

    fn skip_version_number(&mut self, start: Mark) -> Scan {
        let digits = self.source[self.at.byte..]
            .iter()
            .take_while(|byte| byte.is_ascii_digit())
            .count();
        self.take_ascii(digits);
        match digits {
            0 => error(
                start,
                "while scanning a YAML directive, did not find expected version number",
            ),
            1..=9 => Ok(()),
            _ => error(
                start,
                "while scanning a YAML directive, found extremely long version number",
            ),
        }
    }

    fn scan_tag_directive(&mut self, start: Mark) -> Scan<TokenKind<'t>> {
        self.skip_ascii(self.run_of(BLANK));
        let handle = self.scan_tag_handle(start)?;
        if !handle.ends_with('!') {
            return error(
                start,
                "while parsing a tag directive, did not find expected '!'",
            );
        }
        self.skip_ascii(self.run_of(BLANK));
        if self.peek() != b'!' && !is_tag_byte(self.peek()) {
            return error(start, "invalid global tag character");
        }
        let prefix = self.scan_uri(start, |byte| is_in(byte, URI))?;
        if !self.next_is(BLANKZ) {
            return error(
                start,
                "while scanning TAG, did not find expected whitespace or line break",
            );
        }
        Ok(TokenKind::TagDirective { handle, prefix })
    }

    fn scan_tag_handle(&mut self, start: Mark) -> Scan<&'t str> {
        if self.peek() != b'!' {
            return error(start, "while scanning a tag, did not find expected '!'");
        }
        let from = self.at.byte;
        self.take_ascii(1);
        self.skip_ascii(self.run_of(WORD));
        if self.peek() == b'!' {
            self.take_ascii(1);
        }
        Ok(&self.text[from..self.at.byte])
    }

    fn scan_uri(&mut self, start: Mark, accepts: fn(u8) -> bool) -> Scan<&'t str> {
        let mut uri = self.spelling();
        while accepts(self.peek()) {
            if self.peek() == b'%' {
                uri.keep(self.at.byte);
                self.push_uri_escape(start, &mut uri.kept)?;
                uri.from = self.at.byte;
            } else {
                self.take_ascii(1);
            }
        }
        Ok(uri.finish(self.at.byte))
    }

    fn push_uri_escape(&mut self, start: Mark, uri: &mut ArenaString<'t>) -> Scan {
        let mut bytes = [0; 4];
        bytes[0] = self.take_escaped_byte(start)?;
        let Some(length) = encoded_length(bytes[0]) else {
            return error(
                start,
                "while parsing a tag, found an incorrect leading UTF-8 byte",
            );
        };
        for byte in &mut bytes[1..length] {
            *byte = self.take_escaped_byte(start)?;
            if *byte & 0xc0 != 0x80 {
                return error(
                    start,
                    "while parsing a tag, found an incorrect trailing UTF-8 byte",
                );
            }
        }
        let Ok(character) = std::str::from_utf8(&bytes[..length]) else {
            return error(
                start,
                "while parsing a tag, found an invalid UTF-8 codepoint",
            );
        };
        uri.push_str(character);
        Ok(())
    }

    fn take_escaped_byte(&mut self, start: Mark) -> Scan<u8> {
        let digits = (hex_value(self.peek_at(1)), hex_value(self.peek_at(2)));
        let (b'%', (Some(high), Some(low))) = (self.peek(), digits) else {
            return error(
                start,
                "while parsing a tag, found an invalid escape sequence",
            );
        };
        self.take_ascii(3);
        let [byte, ..] = (high * 16 + low).to_le_bytes();
        Ok(byte)
    }

    fn fetch_tag(&mut self) -> Scan {
        self.save_key();
        self.key_allowed = false;
        let start = self.at;
        let kind = if self.peek_at(1) == b'<' {
            self.scan_verbatim_tag(start)?
        } else {
            self.scan_shorthand_tag(start)?
        };
        if !self.ends_word(self.peek()) {
            return error(
                start,
                "while scanning a tag, did not find expected whitespace or line break",
            );
        }
        self.push_until(kind, start, self.at.byte);
        Ok(())
    }

    fn scan_verbatim_tag(&mut self, start: Mark) -> Scan<TokenKind<'t>> {
        self.take_ascii(2);
        let suffix = self.scan_uri(start, |byte| is_in(byte, URI))?;
        if self.peek() != b'>' {
            return error(
                start,
                "while scanning a verbatim tag, did not find the expected '>'",
            );
        }
        self.take_ascii(1);
        Ok(TokenKind::Tag { handle: "", suffix })
    }

    fn scan_shorthand_tag(&mut self, start: Mark) -> Scan<TokenKind<'t>> {
        let named = self.scan_tag_handle(start)?;
        if named.len() > 1 && named.ends_with('!') {
            let suffix = self.scan_uri(start, is_tag_byte)?;
            if suffix.is_empty() {
                return error(start, "while parsing a tag, did not find expected tag URI");
            }
            return Ok(TokenKind::Tag {
                handle: named,
                suffix,
            });
        }
        self.at = start;
        self.take_ascii(1);
        let suffix = self.scan_uri(start, is_tag_byte)?;
        let (handle, suffix) = if suffix.is_empty() {
            ("", "!")
        } else {
            ("!", suffix)
        };
        Ok(TokenKind::Tag { handle, suffix })
    }

    fn fetch_anchor(&mut self, kind: fn(&'t str) -> TokenKind<'t>) -> Scan {
        self.save_key();
        self.key_allowed = false;
        let start = self.at;
        self.take_ascii(1);
        let from = self.at.byte;
        self.move_to(self.end_before(BLANKZ | FLOW));
        let name = &self.text[from..self.at.byte];
        if name.is_empty() {
            return error(
                start,
                "while scanning an anchor or alias, did not find expected alphabetic or numeric character",
            );
        }
        self.push_until(kind(name), start, self.at.byte);
        Ok(())
    }

    fn fetch_flow_start(&mut self, kind: TokenKind<'t>) -> Scan {
        if self.flows.len() == MAX_DEPTH {
            return error(self.at, TOO_DEEP);
        }
        self.save_key();
        self.roll_one_column();
        let mapping = kind == TokenKind::FlowMappingStart;
        self.flows.push(FlowLevel {
            outer_key: self.key.take(),
            mapping,
            pair: if mapping { Pair::Never } else { Pair::Possible },
        });
        self.key_allowed = true;
        self.push_until(kind, self.at, self.at.byte + 1);
        self.take_ascii(1);
        self.skip_to_line_end()?;
        Ok(())
    }

    fn fetch_flow_end(&mut self, kind: TokenKind<'t>) -> Scan {
        let Some(level) = self.flows.pop() else {
            return error(self.at, "misplaced bracket");
        };
        if kind == TokenKind::FlowSequenceEnd && level.pair == Pair::Inside {
            self.push(TokenKind::FlowMappingEnd, self.at);
        }
        self.key = level.outer_key;
        self.key_allowed = false;
        self.push_until(kind, self.at, self.at.byte + 1);
        self.take_ascii(1);
        self.skip_to_line_end()?;
        if self.in_flow() {
            self.adjacent = Some(self.at.byte);
        }
        Ok(())
    }

    fn fetch_flow_entry(&mut self) -> Scan {
        self.drop_key()?;
        self.key_allowed = true;
        if let Some(level) = self.flows.last_mut()
            && level.pair == Pair::Inside
        {
            level.mapping = false;
            level.pair = Pair::Possible;
            self.push(TokenKind::FlowMappingEnd, self.at);
        }
        self.push(TokenKind::FlowEntry, self.at);
        self.take_ascii(1);
        self.skip_to_line_end()?;
        Ok(())
    }

    fn fetch_block_entry(&mut self) -> Scan {
        if self.in_flow() {
            return error(self.at, "\"-\" is only valid inside a block");
        }
        if !self.key_allowed {
            return error(
                self.at,
                "block sequence entries are not allowed in this context",
            );
        }
        let start = self.at;
        self.roll_indent(None, TokenKind::BlockSequenceStart, start);
        self.take_ascii(1);
        let blanks = self.skip_to_line_end()?;
        if blanks.tab && self.peek() == b'-' && is_in(self.peek_at(1), BLANKZ) {
            return error(self.at, "'-' must be followed by a valid YAML whitespace");
        }
        if self.next_is(BREAK) {
            self.roll_one_column();
        }
        self.drop_key()?;
        self.key_allowed = true;
        self.push_until(TokenKind::BlockEntry, start, start.byte + 1);
        Ok(())
    }

    fn fetch_block_scalar(&mut self, style: Style) -> Scan {
        self.save_key();
        self.key_allowed = true;
        let start = self.at;
        let text = self.scan_block_scalar(style)?;
        let end = self.end_of_block();
        self.push_until(TokenKind::Scalar { style, text }, start, end);
        Ok(())
    }

    fn end_of_block(&self) -> usize {
        let read = &self.text[..self.at.byte];
        let written = read.trim_end_matches([' ', '\n', '\r']).len();
        let blanks = self.source[written..]
            .iter()
            .take_while(|byte| **byte == b' ')
            .count();
        written + blanks
    }

    fn take_block_indicators(&mut self, start: Mark) -> Scan<(Chomping, usize)> {
        let leading = self.take_chomping();
        let byte = self.peek();
        if byte == b'0' {
            return error(
                start,
                "while scanning a block scalar, found an indentation indicator equal to 0",
            );
        }
        if !byte.is_ascii_digit() {
            return Ok((leading.unwrap_or(Chomping::Clip), 0));
        }
        self.take_ascii(1);
        let chomping = leading.or_else(|| self.take_chomping());
        Ok((chomping.unwrap_or(Chomping::Clip), usize::from(byte - b'0')))
    }

    fn take_chomping(&mut self) -> Option<Chomping> {
        let chomping = match self.peek() {
            b'+' => Chomping::Keep,
            b'-' => Chomping::Strip,
            _ => return None,
        };
        self.take_ascii(1);
        Some(chomping)
    }

    fn scan_block_scalar(&mut self, style: Style) -> Scan<&'t str> {
        let start = self.at;
        self.take_ascii(1);
        self.unroll_open_columns();
        let (chomping, increment) = self.take_block_indicators(start)?;
        self.skip_to_line_end()?;
        if !self.next_is(BREAKZ) {
            return error(
                start,
                "while scanning a block scalar, did not find expected comment or line break",
            );
        }
        if self.next_is(BREAK) {
            self.skip_break();
        }
        if self.peek() == b'\t' {
            return error(start, "a block scalar content cannot start with a tab");
        }
        let (indent, breaks) = self.open_block(increment);
        let mut text = ArenaString::new_in(self.arena);
        if self.peek() == 0 {
            if chomping == Chomping::Keep {
                push_breaks(&mut text, breaks);
            }
            return Ok(text.into_bump_str());
        }
        if self.at.column < indent && self.column() > self.indent() {
            return error(self.at, "wrongly indented line in block scalar");
        }
        let (ends_in_break, breaks) = self.push_block_lines(&mut text, style, indent, breaks);
        if ends_in_break && chomping != Chomping::Strip {
            text.push('\n');
        }
        if chomping == Chomping::Keep {
            push_breaks(&mut text, breaks);
        }
        Ok(text.into_bump_str())
    }

    fn open_block(&mut self, increment: usize) -> (usize, usize) {
        let outer = (self.indent() + 1).cast_unsigned();
        if increment > 0 {
            let indent = outer.saturating_sub(1) + increment;
            return (indent, self.skip_block_indent(indent));
        }
        let mut indent = outer;
        let mut breaks = 0;
        loop {
            while self.peek() == b' ' {
                self.skip_ascii(1);
            }
            indent = indent.max(self.at.column);
            if !self.next_is(BREAK) {
                return (indent, breaks);
            }
            self.skip_break();
            breaks += 1;
        }
    }

    fn at_block_line(&self, indent: usize) -> bool {
        let is_closed =
            self.next_is(BREAKZ) || self.at_mark() || (indent == 0 && self.at_document_marker());
        self.at.column == indent && !is_closed
    }

    fn push_block_lines(
        &mut self,
        text: &mut ArenaString<'t>,
        style: Style,
        indent: usize,
        mut breaks: usize,
    ) -> (bool, usize) {
        let mut is_first = true;
        let mut after_blank = false;
        let mut ends_in_break = false;
        while self.at_block_line(indent) {
            let is_blank = self.next_is(BLANK);
            let folds = style == Style::Folded && !is_first && !after_blank && !is_blank;
            if folds && breaks == 0 {
                text.push(' ');
            } else {
                push_breaks(text, breaks + usize::from(!is_first && !folds));
            }
            let end = self.line_end();
            text.push_str(&self.text[self.at.byte..end]);
            self.move_to(end);
            is_first = false;
            after_blank = is_blank;
            breaks = 0;
            ends_in_break = self.next_is(BREAK);
            if !ends_in_break {
                break;
            }
            self.skip_break();
            breaks = self.skip_block_indent(indent);
        }
        (ends_in_break, breaks)
    }

    fn skip_block_indent(&mut self, indent: usize) -> usize {
        let mut breaks = 0;
        loop {
            while self.at.column < indent && self.peek() == b' ' {
                self.skip_ascii(1);
            }
            if !self.next_is(BREAK) {
                return breaks;
            }
            self.skip_break();
            breaks += 1;
        }
    }

    fn fetch_quoted(&mut self, style: Style) -> Scan {
        self.save_key();
        self.key_allowed = false;
        let start = self.at;
        let (text, end) = self.scan_quoted(style)?;
        self.push_until(TokenKind::Scalar { style, text }, start, end);
        self.skip_to_next_token()?;
        self.adjacent = Some(self.at.byte);
        Ok(())
    }

    fn scan_quoted(&mut self, style: Style) -> Scan<(&'t str, usize)> {
        let start = self.at;
        let quote = self.peek();
        self.take_ascii(1);
        let mut text = self.spelling();
        loop {
            if self.at.column == 0 && self.at_document_marker() {
                return error(
                    start,
                    "while scanning a quoted scalar, found unexpected document indicator",
                );
            }
            if self.peek() == 0 {
                return error(
                    start,
                    "while scanning a quoted scalar, found unexpected end of stream",
                );
            }
            let is_joined = if style == Style::SingleQuoted {
                self.scan_single_quoted(&mut text)
            } else {
                self.scan_double_quoted(start, &mut text)?
            };
            if self.peek() == quote {
                break;
            }
            self.fold_quoted(is_joined, &mut text)?;
        }
        let text = text.finish(self.at.byte);
        self.take_ascii(1);
        let end = self.at.byte;
        self.skip_to_line_end()?;
        let is_closed = match self.peek() {
            b',' | b'}' | b']' => self.in_flow(),
            b':' => self.in_flow() || start.line == self.at.line,
            byte => is_in(byte, BREAKZ),
        };
        if !is_closed {
            return error(
                self.at,
                "invalid trailing content after double-quoted scalar",
            );
        }
        Ok((text, end))
    }

    fn skip_quoted_run(&mut self, stops: impl Fn(u8) -> bool) {
        let rest = &self.source[self.at.byte..];
        let run = rest
            .iter()
            .position(|byte| is_in(*byte, BLANKZ) || stops(*byte))
            .unwrap_or(rest.len());
        self.move_to(self.at.byte + run);
        self.leading = false;
    }

    fn scan_single_quoted(&mut self, text: &mut Spelling<'t>) -> bool {
        loop {
            self.skip_quoted_run(|byte| byte == b'\'');
            if self.peek() != b'\'' || self.peek_at(1) != b'\'' {
                return false;
            }
            text.keep(self.at.byte + 1);
            self.take_ascii(2);
            text.from = self.at.byte;
        }
    }

    fn scan_double_quoted(&mut self, start: Mark, text: &mut Spelling<'t>) -> Scan<bool> {
        loop {
            self.skip_quoted_run(|byte| matches!(byte, b'"' | b'\\'));
            if self.peek() != b'\\' {
                return Ok(false);
            }
            text.keep(self.at.byte);
            if is_in(self.peek_at(1), BREAK) {
                self.take_ascii(1);
                self.skip_break();
                text.from = self.at.byte;
                return Ok(true);
            }
            text.kept.push(self.take_escape(start)?);
            text.from = self.at.byte;
        }
    }

    fn fold_quoted(&mut self, is_joined: bool, text: &mut Spelling<'t>) -> Scan {
        let end = self.at.byte;
        let mut is_folded = is_joined;
        let mut breaks = 0;
        loop {
            match self.peek() {
                b'\n' | b'\r' => {
                    if is_folded {
                        breaks += 1;
                    } else {
                        text.keep(end);
                        is_folded = true;
                    }
                    self.skip_break();
                }
                b'\t' if is_folded && self.column() < self.indent() => {
                    return error(self.at, "tab cannot be used as indentation");
                }
                b' ' | b'\t' => self.skip_ascii(1),
                _ => break,
            }
        }
        if is_folded {
            if breaks > 0 || !is_joined {
                text.fold(breaks);
            }
            text.from = self.at.byte;
        }
        Ok(())
    }

    fn take_escape(&mut self, start: Mark) -> Scan<char> {
        let (code, digits) = match self.peek_at(1) {
            b'0' => (0, 0),
            b'a' => (0x07, 0),
            b'b' => (0x08, 0),
            b't' | b'\t' => (0x09, 0),
            b'n' => (0x0a, 0),
            b'v' => (0x0b, 0),
            b'f' => (0x0c, 0),
            b'r' => (0x0d, 0),
            b'e' => (0x1b, 0),
            byte @ (b' ' | b'"' | b'/' | b'\\') => (u32::from(byte), 0),
            b'N' => (0x85, 0),
            b'_' => (0xa0, 0),
            b'L' => (0x2028, 0),
            b'P' => (0x2029, 0),
            b'x' => (0, 2),
            b'u' => (0, 4),
            b'U' => (0, 8),
            _ => {
                return error(
                    start,
                    "while parsing a quoted scalar, found unknown escape character",
                );
            }
        };
        let code = (2..2 + digits).try_fold(code, |code, ahead| {
            hex_value(self.peek_at(ahead)).map(|digit| (code << 4) | digit)
        });
        let Some(code) = code else {
            return error(
                start,
                "while parsing a quoted scalar, did not find expected hexadecimal number",
            );
        };
        let Some(character) = char::from_u32(code) else {
            return error(
                start,
                "while parsing a quoted scalar, found invalid Unicode character escape code",
            );
        };
        self.take_ascii(2 + digits);
        Ok(character)
    }

    fn fetch_plain(&mut self) -> Scan {
        self.save_key();
        self.key_allowed = false;
        self.unroll_open_columns();
        let indent = self.indent() + 1;
        let start = self.at;
        let stops = BLANKZ | COLON | if self.in_flow() { FLOW } else { 0 };
        let mut end = start.byte;
        let mut text = self.spelling();
        let mut folded = None;
        loop {
            let byte = self.peek();
            if byte == b'#' && self.at.byte > end && folded.is_none() && !self.in_flow() {
                self.interrupted = Some(self.at);
            }
            if byte == b'#' || (self.at.column == 0 && self.at_document_marker()) {
                break;
            }
            if self.in_flow() && end == start.byte && byte == b'-' && is_in(self.peek_at(1), FLOW) {
                return error(
                    self.at,
                    "plain scalar cannot start with '-' followed by ,[]{}",
                );
            }
            if !is_in(byte, BLANKZ) && self.can_be_plain() {
                if let Some(breaks) = folded.take() {
                    text.keep(end);
                    text.fold(breaks);
                    text.from = self.at.byte;
                }
                self.leading = false;
                end = self.end_before(stops);
                self.move_to(end);
            }
            if !self.next_is(BLANK | BREAK) {
                break;
            }
            self.skip_plain_blanks(start, indent, &mut folded)?;
            if !self.in_flow() && self.column() < indent {
                break;
            }
        }
        self.key_allowed |= self.leading;
        if end == start.byte {
            return error(start, "unexpected end of plain scalar");
        }
        let kind = TokenKind::Scalar {
            style: Style::Plain,
            text: text.finish(end),
        };
        self.push_until(kind, start, end);
        Ok(())
    }

    fn skip_plain_blanks(
        &mut self,
        start: Mark,
        indent: isize,
        folded: &mut Option<usize>,
    ) -> Scan {
        loop {
            match self.peek() {
                b'\n' | b'\r' => {
                    *folded = Some(folded.map_or(0, |breaks| breaks + 1));
                    self.skip_break();
                }
                b'\t' if self.leading && self.column() < indent => {
                    self.skip_to_line_end()?;
                    if !self.next_is(BREAKZ) {
                        return error(start, "while scanning a plain scalar, found a tab");
                    }
                }
                b' ' | b'\t' => self.skip_ascii(1),
                _ => return Ok(()),
            }
        }
    }

    fn fetch_key(&mut self) -> Scan {
        if let Some(level) = self.flows.last_mut() {
            level.mapping = true;
        } else if self.key_allowed {
            self.roll_indent(None, TokenKind::BlockMappingStart, self.at);
        } else {
            return error(self.at, "mapping keys are not allowed in this context");
        }
        self.drop_key()?;
        self.key_allowed = !self.in_flow();
        self.push_until(TokenKind::Key, self.at, self.at.byte + 1);
        self.take_ascii(1);
        if self.in_flow() {
            return self.skip_to_next_token();
        }
        self.skip_separation()?;
        if self.peek() == b'\t' {
            return error(self.at, "tabs disallowed in this context");
        }
        Ok(())
    }

    fn fetch_flow_value(&mut self, after: u8) -> Scan {
        if !self.is_adjacent() && matches!(after, b'[' | b'{') {
            return error(self.at, "':' may not precede any of `[{` in flow mapping");
        }
        self.fetch_value()
    }

    fn opens_pair(&mut self) -> bool {
        match self.flows.last_mut() {
            Some(level) if !level.mapping && level.pair != Pair::Never => {
                level.pair = Pair::Inside;
                true
            }
            _ => false,
        }
    }

    fn fetch_value(&mut self) -> Scan {
        let start = self.at;
        let opens_pair = self.opens_pair();
        self.take_ascii(1);
        let is_tabbed = self.peek() == b'\t' && !self.skip_to_line_end()?.space;
        if is_tabbed && self.peek() == b'-' && is_in(self.peek_at(1), BLANKZ) {
            return error(self.at, "':' must be followed by a valid YAML whitespace");
        }
        if let Some(key) = self.key.take() {
            self.insert(key.number, TokenKind::Key, key.at);
            if opens_pair {
                if key.at.line < start.line {
                    return error(start, "illegal placement of ':' indicator");
                }
                self.insert(key.number, TokenKind::FlowMappingStart, key.at);
            }
            self.roll_indent(Some(key.number), TokenKind::BlockMappingStart, key.at);
            self.key_allowed = false;
        } else {
            if opens_pair {
                self.push(TokenKind::FlowMappingStart, start);
            }
            if !self.in_flow() {
                if !self.key_allowed {
                    return error(start, "mapping values are not allowed in this context");
                }
                self.roll_indent(None, TokenKind::BlockMappingStart, start);
            }
            self.key_allowed = !self.in_flow() && !is_tabbed;
        }
        self.roll_one_column();
        self.push_until(TokenKind::Value, start, start.byte + 1);
        Ok(())
    }

    fn roll_indent(&mut self, number: Option<usize>, kind: TokenKind<'t>, at: Mark) {
        if self.in_flow() {
            return;
        }
        let column = at.column.cast_signed();
        self.indents
            .pop_if(|indent| indent.column <= column && !indent.needs_block_end);
        if self.indent() >= column {
            return;
        }
        self.indents.push(Indent {
            column,
            needs_block_end: true,
        });
        match number {
            Some(number) => self.insert(number, kind, at),
            None => self.push(kind, at),
        }
    }

    fn unroll_indent(&mut self, column: isize) {
        if self.in_flow() {
            return;
        }
        while let Some(indent) = self.indents.pop_if(|indent| indent.column > column) {
            if indent.needs_block_end {
                self.push(TokenKind::BlockEnd, self.at);
            }
        }
    }

    fn roll_one_column(&mut self) {
        if let Some(indent) = self.indents.last()
            && indent.needs_block_end
            && !self.in_flow()
        {
            let column = indent.column + 1;
            self.indents.push(Indent {
                column,
                needs_block_end: false,
            });
        }
    }

    fn unroll_open_columns(&mut self) {
        while self
            .indents
            .pop_if(|indent| !indent.needs_block_end)
            .is_some()
        {}
    }
}
