use bumpalo::Bump;
use rustc_hash::FxHashMap;

use crate::languages::data::Style;

use super::scanner::{MISPLACED_MARK, Mark, Scan, ScanError, Scanner, Token, TokenKind};

const CORE_TAGS: &str = "tag:yaml.org,2002:";

#[derive(Clone, Copy)]
enum State {
    Document,
    DocumentEnd,
    BlockSequenceEntry,
    IndentlessSequenceEntry,
    BlockMappingKey,
    BlockMappingValue,
    FlowSequenceFirstEntry,
    FlowSequenceEntry,
    FlowPairKey,
    FlowPairValue,
    FlowPairEnd,
    FlowMappingFirstKey,
    FlowMappingKey,
    FlowMappingValue,
    FlowMappingMissingValue,
}

#[derive(Debug, Clone, Copy)]
pub struct Properties<'t> {
    pub at: Mark,
    pub anchor: Option<&'t str>,
    pub tag: Option<&'t str>,
}

#[derive(Debug, Clone, Copy)]
pub enum Event<'t> {
    Alias {
        at: Mark,
        name: &'t str,
    },
    Missing {
        at: Mark,
    },
    Scalar {
        node: Properties<'t>,
        style: Style,
        text: &'t str,
    },
    SequenceStart(Properties<'t>),
    MappingStart(Properties<'t>),
    CollectionEnd,
}

pub struct Parser<'t> {
    scanner: Scanner<'t>,
    arena: &'t Bump,
    held: Option<Token<'t>>,
    end: usize,
    state: State,
    outer: Vec<State>,
    tags: FxHashMap<&'t str, &'t str>,
}

const fn error<T>(at: Mark, info: &'static str) -> Scan<T> {
    Err(ScanError { at, info })
}

const fn is_directive(kind: TokenKind<'_>) -> bool {
    matches!(
        kind,
        TokenKind::VersionDirective | TokenKind::TagDirective { .. } | TokenKind::ReservedDirective
    )
}

impl<'t> Parser<'t> {
    pub fn new(text: &'t str, arena: &'t Bump) -> Self {
        Self {
            scanner: Scanner::new(text, arena),
            arena,
            held: None,
            end: 0,
            state: State::Document,
            outer: Vec::new(),
            tags: FxHashMap::default(),
        }
    }

    pub fn is_at_end(&mut self) -> bool {
        self.peek()
            .is_ok_and(|token| token.kind == TokenKind::StreamEnd)
    }

    pub fn goes_on(&mut self) -> bool {
        if self.is_at_end() {
            return false;
        }
        self.state = State::Document;
        self.tags.clear();
        true
    }

    pub fn take(&mut self) -> Scan<Option<Event<'t>>> {
        let event = match self.state {
            State::Document => return self.document(),
            State::DocumentEnd => return self.document_end(),
            State::BlockSequenceEntry => self.block_sequence_entry(),
            State::IndentlessSequenceEntry => self.indentless_sequence_entry(),
            State::BlockMappingKey => self.block_mapping_key(),
            State::BlockMappingValue => self.block_mapping_value(),
            State::FlowSequenceFirstEntry => self.flow_sequence_entry(true),
            State::FlowSequenceEntry => self.flow_sequence_entry(false),
            State::FlowPairKey => self.flow_pair_key(),
            State::FlowPairValue => self.flow_pair_value(),
            State::FlowPairEnd => {
                self.state = State::FlowSequenceEntry;
                Ok(Event::CollectionEnd)
            }
            State::FlowMappingFirstKey => self.flow_mapping_key(true),
            State::FlowMappingKey => self.flow_mapping_key(false),
            State::FlowMappingValue => self.flow_mapping_value(),
            State::FlowMappingMissingValue => {
                let at = self.peek()?.at;
                Ok(self.missing(at, State::FlowMappingKey))
            }
        };
        event.map(Some)
    }

    fn peek(&mut self) -> Scan<Token<'t>> {
        if let Some(token) = self.held {
            return Ok(token);
        }
        let token = self.scanner.take()?;
        self.held = Some(token);
        Ok(token)
    }

    #[must_use]
    pub const fn end(&self) -> usize {
        self.end
    }

    const fn skip(&mut self) {
        if let Some(Token { at, end, .. }) = self.held
            && end > at.byte
        {
            self.end = end;
        }
        self.held = None;
    }

    fn leave(&mut self) {
        self.state = self.outer.pop().unwrap_or(State::DocumentEnd);
    }

    const fn missing(&mut self, at: Mark, next: State) -> Event<'t> {
        self.state = next;
        Event::Missing { at }
    }

    fn end_collection(&mut self) -> Event<'t> {
        self.leave();
        self.skip();
        Event::CollectionEnd
    }

    fn document(&mut self) -> Scan<Option<Event<'t>>> {
        let mut first = self.peek()?;
        while matches!(
            first.kind,
            TokenKind::DocumentEnd | TokenKind::ByteOrderMark
        ) {
            self.skip();
            first = self.peek()?;
        }
        if first.kind == TokenKind::StreamEnd {
            return Ok(None);
        }
        if first.kind == TokenKind::DocumentStart || is_directive(first.kind) {
            self.document_start()?;
            let token = self.peek()?;
            if is_directive(token.kind)
                || matches!(
                    token.kind,
                    TokenKind::DocumentStart
                        | TokenKind::DocumentEnd
                        | TokenKind::ByteOrderMark
                        | TokenKind::StreamEnd
                )
            {
                return Ok(Some(self.missing(token.at, State::DocumentEnd)));
            }
        }
        self.outer.push(State::DocumentEnd);
        self.node(true, false).map(Some)
    }

    fn document_start(&mut self) -> Scan {
        let mut is_versioned = false;
        loop {
            let token = self.peek()?;
            match token.kind {
                TokenKind::VersionDirective if is_versioned => {
                    return error(token.at, "duplicate version directive");
                }
                TokenKind::VersionDirective => is_versioned = true,
                TokenKind::TagDirective { handle, prefix } => {
                    if self.tags.insert(handle, prefix).is_some() {
                        return error(
                            token.at,
                            "the TAG directive must only be given at most once per handle in the same document",
                        );
                    }
                }
                TokenKind::ReservedDirective => {}
                TokenKind::DocumentStart => {
                    self.skip();
                    return Ok(());
                }
                TokenKind::ByteOrderMark => return error(token.at, MISPLACED_MARK),
                _ => return error(token.at, "did not find expected <document start>"),
            }
            self.skip();
        }
    }

    fn document_end(&mut self) -> Scan<Option<Event<'t>>> {
        let first = self.peek()?;
        let mut token = first;
        while token.kind == TokenKind::ByteOrderMark {
            self.skip();
            token = self.peek()?;
        }
        match token.kind {
            TokenKind::DocumentStart | TokenKind::DocumentEnd | TokenKind::StreamEnd => Ok(None),
            _ if first.kind == TokenKind::ByteOrderMark => error(first.at, MISPLACED_MARK),
            kind if is_directive(kind) => error(
                token.at,
                "missing explicit document end marker before directive",
            ),
            _ => error(token.at, "did not find expected <document start>"),
        }
    }

    fn node(&mut self, is_block: bool, is_indentless: bool) -> Scan<Event<'t>> {
        let first = self.peek()?;
        if let TokenKind::Alias(name) = first.kind {
            self.leave();
            self.skip();
            return Ok(Event::Alias { at: first.at, name });
        }
        let node = self.properties(first.at)?;
        let token = self.peek()?;
        let (state, event) = match token.kind {
            TokenKind::Scalar { style, text } => {
                self.leave();
                self.skip();
                return Ok(Event::Scalar { node, style, text });
            }
            TokenKind::BlockEntry if is_indentless => {
                self.state = State::IndentlessSequenceEntry;
                return Ok(Event::SequenceStart(node));
            }
            TokenKind::BlockSequenceStart if is_block => {
                (State::BlockSequenceEntry, Event::SequenceStart(node))
            }
            TokenKind::BlockMappingStart if is_block => {
                (State::BlockMappingKey, Event::MappingStart(node))
            }
            TokenKind::FlowSequenceStart => {
                (State::FlowSequenceFirstEntry, Event::SequenceStart(node))
            }
            TokenKind::FlowMappingStart => (State::FlowMappingFirstKey, Event::MappingStart(node)),
            _ if node.anchor.is_none() && node.tag.is_none() => {
                return error(token.at, "did not find expected node content");
            }
            _ => {
                self.leave();
                return Ok(Event::Scalar {
                    node,
                    style: Style::Plain,
                    text: "",
                });
            }
        };
        self.skip();
        self.state = state;
        Ok(event)
    }

    fn properties(&mut self, at: Mark) -> Scan<Properties<'t>> {
        let mut node = Properties {
            at,
            anchor: None,
            tag: None,
        };
        loop {
            match self.peek()?.kind {
                TokenKind::Anchor(name) if node.anchor.is_none() => node.anchor = Some(name),
                TokenKind::Tag { handle, suffix } if node.tag.is_none() => {
                    node.tag = Some(self.resolve_tag(at, handle, suffix)?);
                }
                _ => return Ok(node),
            }
            self.skip();
        }
    }

    fn resolve_tag(&self, at: Mark, handle: &'t str, suffix: &'t str) -> Scan<&'t str> {
        let prefix = match self.tags.get(handle) {
            Some(&CORE_TAGS) => "!!",
            Some(prefix) => prefix,
            None if handle.len() > 2 => return error(at, "the handle wasn't declared"),
            None => handle,
        };
        Ok(self.arena.alloc_str(&[prefix, suffix].concat()))
    }

    fn block_mapping_key(&mut self) -> Scan<Event<'t>> {
        let token = self.peek()?;
        match token.kind {
            TokenKind::Key => {
                self.skip();
                let next = self.peek()?;
                if matches!(
                    next.kind,
                    TokenKind::Key | TokenKind::Value | TokenKind::BlockEnd
                ) {
                    return Ok(self.missing(next.at, State::BlockMappingValue));
                }
                self.outer.push(State::BlockMappingValue);
                self.node(true, true)
            }
            TokenKind::Value => Ok(self.missing(token.at, State::BlockMappingValue)),
            TokenKind::BlockEnd => Ok(self.end_collection()),
            _ => error(token.at, "did not find expected key"),
        }
    }

    fn block_mapping_value(&mut self) -> Scan<Event<'t>> {
        let token = self.peek()?;
        if token.kind == TokenKind::Value {
            self.skip();
            if !matches!(
                self.peek()?.kind,
                TokenKind::Key | TokenKind::Value | TokenKind::BlockEnd
            ) {
                self.outer.push(State::BlockMappingKey);
                return self.node(true, true);
            }
        }
        Ok(self.missing(token.at, State::BlockMappingKey))
    }

    fn block_sequence_entry(&mut self) -> Scan<Event<'t>> {
        let token = self.peek()?;
        match token.kind {
            TokenKind::BlockEnd => Ok(self.end_collection()),
            TokenKind::BlockEntry => {
                self.skip();
                if matches!(
                    self.peek()?.kind,
                    TokenKind::BlockEntry | TokenKind::BlockEnd
                ) {
                    return Ok(self.missing(token.at.after_one_byte(), State::BlockSequenceEntry));
                }
                self.outer.push(State::BlockSequenceEntry);
                self.node(true, false)
            }
            _ => error(token.at, "did not find expected '-' indicator"),
        }
    }

    fn indentless_sequence_entry(&mut self) -> Scan<Event<'t>> {
        let token = self.peek()?;
        if token.kind != TokenKind::BlockEntry {
            self.leave();
            return Ok(Event::CollectionEnd);
        }
        self.skip();
        if matches!(
            self.peek()?.kind,
            TokenKind::BlockEntry | TokenKind::Key | TokenKind::Value | TokenKind::BlockEnd
        ) {
            return Ok(self.missing(token.at.after_one_byte(), State::IndentlessSequenceEntry));
        }
        self.outer.push(State::IndentlessSequenceEntry);
        self.node(true, false)
    }

    fn flow_sequence_entry(&mut self, is_first: bool) -> Scan<Event<'t>> {
        let mut token = self.peek()?;
        if !is_first && token.kind != TokenKind::FlowSequenceEnd {
            if token.kind != TokenKind::FlowEntry {
                return error(token.at, "expected ',' or ']'");
            }
            self.skip();
            token = self.peek()?;
        }
        match token.kind {
            TokenKind::FlowSequenceEnd => Ok(self.end_collection()),
            TokenKind::Key => {
                self.skip();
                self.state = State::FlowPairKey;
                Ok(Event::MappingStart(Properties {
                    at: token.at,
                    anchor: None,
                    tag: None,
                }))
            }
            _ => {
                self.outer.push(State::FlowSequenceEntry);
                self.node(false, false)
            }
        }
    }

    fn flow_pair_key(&mut self) -> Scan<Event<'t>> {
        let token = self.peek()?;
        if matches!(
            token.kind,
            TokenKind::Value | TokenKind::FlowEntry | TokenKind::FlowSequenceEnd
        ) {
            self.skip();
            return Ok(self.missing(token.at, State::FlowPairValue));
        }
        self.outer.push(State::FlowPairValue);
        self.node(false, false)
    }

    fn flow_pair_value(&mut self) -> Scan<Event<'t>> {
        let mut token = self.peek()?;
        if token.kind == TokenKind::Value {
            self.skip();
            token = self.peek()?;
            if !matches!(
                token.kind,
                TokenKind::FlowEntry | TokenKind::FlowSequenceEnd
            ) {
                self.outer.push(State::FlowPairEnd);
                return self.node(false, false);
            }
        }
        Ok(self.missing(token.at, State::FlowPairEnd))
    }

    fn flow_mapping_key(&mut self, is_first: bool) -> Scan<Event<'t>> {
        let mut token = self.peek()?;
        if !is_first && token.kind != TokenKind::FlowMappingEnd {
            if token.kind != TokenKind::FlowEntry {
                return error(token.at, "did not find expected ',' or '}'");
            }
            self.skip();
            token = self.peek()?;
        }
        match token.kind {
            TokenKind::FlowMappingEnd => Ok(self.end_collection()),
            TokenKind::Value => Ok(self.missing(token.at, State::FlowMappingValue)),
            TokenKind::Key => {
                self.skip();
                let next = self.peek()?;
                if matches!(
                    next.kind,
                    TokenKind::Value | TokenKind::FlowEntry | TokenKind::FlowMappingEnd
                ) {
                    return Ok(self.missing(next.at, State::FlowMappingValue));
                }
                self.outer.push(State::FlowMappingValue);
                self.node(false, false)
            }
            _ => {
                self.outer.push(State::FlowMappingMissingValue);
                self.node(false, false)
            }
        }
    }

    fn flow_mapping_value(&mut self) -> Scan<Event<'t>> {
        let token = self.peek()?;
        if token.kind == TokenKind::Value {
            self.skip();
            if !matches!(
                self.peek()?.kind,
                TokenKind::FlowEntry | TokenKind::FlowMappingEnd
            ) {
                self.outer.push(State::FlowMappingKey);
                return self.node(false, false);
            }
        }
        Ok(self.missing(token.at, State::FlowMappingKey))
    }
}
