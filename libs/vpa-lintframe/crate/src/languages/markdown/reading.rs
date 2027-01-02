use std::collections::BTreeSet;
use std::ops::{Deref, Range};

use pulldown_cmark::{
    CodeBlockKind, Event, HeadingLevel, LinkType, Options, Parser, RefDefs, Tag as Start, TagEnd,
};

use super::kind::{Kind, Kinds, LinkKind, Tag};
use super::math;
use crate::tree::{self, Builder, Span};

const MOST_READINGS: usize = 16;

#[derive(Debug, Clone)]
pub struct Definition {
    pub label: String,
    pub destination: String,
    pub start: usize,
    pub end: usize,
}

#[derive(Debug)]
pub struct Tree {
    made: tree::Tree<Kind>,
    pub definitions: Vec<Definition>,
    pub undefined_references: Vec<UndefinedReference>,
}

#[derive(Debug, Clone)]
pub struct UndefinedReference {
    pub label: String,
    pub link: LinkKind,
    pub start: usize,
    pub end: usize,
}

#[must_use]
pub fn options() -> Options {
    Options::ENABLE_TABLES
        | Options::ENABLE_FOOTNOTES
        | Options::ENABLE_STRIKETHROUGH
        | Options::ENABLE_TASKLISTS
        | Options::ENABLE_GFM
}

const fn link_kind(link: LinkType) -> LinkKind {
    match link {
        LinkType::Inline | LinkType::WikiLink { .. } => LinkKind::Inline,
        LinkType::Reference | LinkType::ReferenceUnknown => LinkKind::Reference,
        LinkType::Collapsed | LinkType::CollapsedUnknown => LinkKind::Collapsed,
        LinkType::Shortcut | LinkType::ShortcutUnknown => LinkKind::Shortcut,
        LinkType::Autolink => LinkKind::Autolink,
        LinkType::Email => LinkKind::Email,
    }
}

const fn level(level: HeadingLevel) -> u8 {
    match level {
        HeadingLevel::H1 => 1,
        HeadingLevel::H2 => 2,
        HeadingLevel::H3 => 3,
        HeadingLevel::H4 => 4,
        HeadingLevel::H5 => 5,
        HeadingLevel::H6 => 6,
    }
}

fn opens_atx_heading(text: &str) -> bool {
    let line = text.trim_start();
    let rest = line.trim_start_matches('#');
    (1..=6).contains(&(line.len() - rest.len()))
        && rest
            .chars()
            .next()
            .is_none_or(|next| matches!(next, ' ' | '\t' | '\n'))
}

fn container(tag: Start<'_>, text: &str, range: &Range<usize>) -> Kind {
    match tag {
        Start::Paragraph => Kind::Paragraph,
        Start::Heading { level: l, .. } => Kind::Heading {
            level: level(l),
            setext: !opens_atx_heading(&text[range.start..]),
        },
        Start::BlockQuote(_) => Kind::BlockQuote,
        Start::CodeBlock(CodeBlockKind::Fenced(info)) => Kind::CodeBlock {
            fenced: true,
            info: info.into_string(),
        },
        Start::CodeBlock(CodeBlockKind::Indented) => Kind::CodeBlock {
            fenced: false,
            info: String::new(),
        },
        Start::HtmlBlock => Kind::HtmlBlock,
        Start::List(start) => Kind::List {
            ordered: start.is_some(),
            start,
        },
        Start::Item => Kind::ListItem,
        Start::FootnoteDefinition(label) => Kind::FootnoteDefinition {
            label: label.into_string(),
        },
        Start::Table(_) => Kind::Table,
        Start::TableHead => Kind::TableHead,
        Start::TableRow => Kind::TableRow,
        Start::TableCell => Kind::TableCell,
        Start::Emphasis => Kind::Emphasis,
        Start::Strong => Kind::Strong,
        Start::Strikethrough => Kind::Strikethrough,
        Start::Link {
            link_type,
            dest_url,
            title,
            id,
        } => Kind::Link {
            link: link_kind(link_type),
            destination: dest_url.into_string(),
            title: title.into_string(),
            label: id.into_string(),
        },
        Start::Image {
            link_type,
            dest_url,
            title,
            id,
        } => Kind::Image {
            link: link_kind(link_type),
            destination: dest_url.into_string(),
            title: title.into_string(),
            label: id.into_string(),
        },
        _ => Kind::Other,
    }
}

fn leaf_kind(event: Event<'_>) -> Kind {
    match event {
        Event::Text(_) => Kind::Text,
        Event::Code(_) => Kind::Code,
        Event::Html(_) => Kind::Html,
        Event::InlineHtml(_) => Kind::InlineHtml,
        Event::SoftBreak => Kind::SoftBreak,
        Event::HardBreak => Kind::HardBreak,
        Event::Rule => Kind::ThematicBreak,
        Event::FootnoteReference(label) => Kind::FootnoteReference {
            label: label.into_string(),
        },
        Event::TaskListMarker(checked) => Kind::TaskListMarker { checked },
        _ => Kind::Other,
    }
}

fn marker_at(text: &str, start: usize) -> usize {
    let written = &text[start..];
    start + written.len() - written.trim_start_matches([' ', '\t', '\n', '>']).len()
}

fn text_unlike_source<'event>(event: &'event Event<'_>, written: &str) -> Option<&'event str> {
    match event {
        Event::Text(text) | Event::Code(text) | Event::InlineHtml(text) => {
            Some(text.as_ref()).filter(|text| *text != written)
        }
        _ => None,
    }
}

fn breaks_the_line(line_end: &str) -> bool {
    line_end.starts_with('\\') || line_end.trim_end_matches(['\r', '\n']).ends_with("  ")
}

fn undefined_reference(
    link: &pulldown_cmark::BrokenLink<'_>,
    body: &str,
    base: usize,
) -> Option<UndefinedReference> {
    if matches!(link.link_type, LinkType::Reference) && !body[link.span.clone()].contains("][") {
        return None;
    }
    Some(UndefinedReference {
        label: link.reference.to_string(),
        link: link_kind(link.link_type),
        start: link.span.start + base,
        end: link.span.end
            + base
            + if matches!(
                link.link_type,
                LinkType::Collapsed | LinkType::CollapsedUnknown
            ) && body[link.span.end..].starts_with("[]")
            {
                2
            } else {
                0
            },
    })
}

fn extend_collapsed(nodes: &mut [tree::Node<Kind>], text: &str) {
    for node in nodes {
        if let Kind::Link {
            link: LinkKind::Collapsed,
            ..
        }
        | Kind::Image {
            link: LinkKind::Collapsed,
            ..
        } = node.kind
            && text[node.end..].starts_with("[]")
        {
            node.end += 2;
        }
    }
}

fn definitions_in(written: &RefDefs<'_>, base: usize) -> Vec<Definition> {
    let mut definitions: Vec<Definition> = written
        .iter()
        .map(|(label, def)| Definition {
            label: label.to_owned(),
            destination: def.dest.to_string(),
            start: def.span.start + base,
            end: def.span.end + base,
        })
        .collect();
    definitions.sort_unstable_by_key(|definition| definition.start);
    definitions
}

const BYTES_PER_NODE: usize = 16;

const WITHOUT_MATH: Kinds = Tag::set([
    Tag::Emphasis,
    Tag::Link,
    Tag::Image,
    Tag::CodeBlock,
    Tag::HtmlBlock,
]);

struct Reading<'body> {
    body: &'body str,
    base: usize,
    has_dollars: bool,
    made: Builder<Kind>,
    unsettled: Vec<math::Part>,
}

impl<'body> Reading<'body> {
    fn new(body: &'body str, base: usize) -> Self {
        let expected = body.len() / BYTES_PER_NODE + 1;
        Self {
            body,
            base,
            has_dollars: body.contains('$'),
            made: Builder::new(
                Kind::Document { front_matter: None },
                base..base + body.len(),
                expected,
            ),
            unsettled: Vec::new(),
        }
    }

    const fn in_text(&self, range: &Range<usize>) -> Range<usize> {
        range.start + self.base..range.end + self.base
    }

    fn push_part(&mut self, part: math::Part) {
        let range = self.in_text(&part.range);
        self.made.leaf(part.kind, range, part.parsed);
    }

    fn open(&mut self, kind: Kind, range: &Range<usize>) {
        self.settle();
        self.made.open(kind, self.in_text(range));
    }

    fn close(&mut self) {
        self.settle();
        self.made.close();
    }

    fn part(&self, event: Event<'_>, range: Range<usize>) -> math::Part {
        let written = &self.body[range.clone()];
        let parsed = text_unlike_source(&event, written).map(str::to_owned);
        let kind = match event {
            Event::HardBreak if !breaks_the_line(written) => Kind::SoftBreak,
            event => leaf_kind(event),
        };
        math::Part {
            kind,
            range,
            parsed,
        }
    }

    fn is_plain(&self, part: &math::Part) -> bool {
        match part.kind {
            Kind::Text | Kind::SoftBreak => true,
            Kind::InlineHtml => self.body[part.range.clone()].starts_with("<!--"),
            _ => false,
        }
    }

    fn leaf(&mut self, event: Event<'_>, range: Range<usize>) {
        let part = self.part(event, range);
        if self.has_dollars && !self.made.above().meets(WITHOUT_MATH) && self.is_plain(&part) {
            self.unsettled.push(part);
        } else {
            self.settle();
            self.push_part(part);
        }
    }

    fn settle(&mut self) {
        if !self.unsettled.is_empty() {
            let leaves = std::mem::take(&mut self.unsettled);
            for part in math::split(self.body, leaves, math::in_text) {
                self.push_part(part);
            }
        }
    }

    fn marked(&self, range: Range<usize>) -> Range<usize> {
        let written = self.body[range.clone()].trim_end_matches([' ', '\t']);
        range.start..range.start + written.len()
    }

    fn event(&mut self, event: Event<'_>, range: Range<usize>) {
        match event {
            Event::Start(tag) => {
                let range = match tag {
                    Start::List(_) | Start::Item => marker_at(self.body, range.start)..range.end,
                    Start::Emphasis | Start::Strong | Start::Strikethrough => self.marked(range),
                    _ => range,
                };
                self.open(container(tag, self.body, &range), &range);
            }
            Event::End(_) => self.close(),
            code @ Event::Code(_) => self.leaf(code, self.marked(range)),
            leaf => self.leaf(leaf, range),
        }
    }

    fn paragraph(&mut self, range: &Range<usize>, events: Vec<(Event<'_>, Range<usize>)>) {
        self.open(Kind::Paragraph, range);
        let math = self.only_math(&events);
        if math.is_empty() {
            for (event, range) in events {
                self.event(event, range);
            }
        } else {
            for part in math {
                self.push_part(part);
            }
        }
        self.close();
    }

    fn only_math(&self, events: &[(Event<'_>, Range<usize>)]) -> Vec<math::Part> {
        let mut leaves = Vec::new();
        for (event, range) in events {
            if matches!(
                event,
                Event::Start(Start::Emphasis | Start::Strong | Start::Strikethrough)
                    | Event::End(TagEnd::Emphasis | TagEnd::Strong | TagEnd::Strikethrough)
            ) {
                continue;
            }
            let part = self.part(event.clone(), range.clone());
            if !self.is_plain(&part) && part.kind != Kind::HardBreak {
                return Vec::new();
            }
            leaves.push(part);
        }
        let parts = math::split(self.body, leaves, math::in_a_whole_paragraph);
        let holds_math = parts
            .iter()
            .any(|part| matches!(part.kind, Kind::Math { .. }));
        if holds_math { parts } else { Vec::new() }
    }
}

impl Tree {
    pub(crate) const fn inner(&self) -> &tree::Tree<Kind> {
        &self.made
    }

    pub(crate) fn with_front_matter(mut self, front_matter: Option<Span>) -> Self {
        self.made.nodes[0].kind = Kind::Document { front_matter };
        self
    }

    pub(crate) fn parse(text: &str, base: usize) -> Self {
        let mut refused = BTreeSet::new();
        for _ in 0..MOST_READINGS {
            let (masked, blocks) = math::hide_blocks(&text[base..], &refused);
            let (tree, misread) = Self::read(text, base, &masked, &blocks);
            if misread.is_empty() {
                return tree;
            }
            refused.extend(misread);
        }
        Self::read(text, base, &text[base..], &[]).0
    }

    fn read(text: &str, base: usize, body: &str, math: &[Range<usize>]) -> (Self, Vec<usize>) {
        let broken = std::cell::RefCell::new(Vec::new());
        let mut callback = |link: pulldown_cmark::BrokenLink<'_>| {
            if let Some(reference) = undefined_reference(&link, body, base) {
                broken.borrow_mut().push(reference);
            }
            None
        };
        let parser = Parser::new_with_broken_link_callback(body, options(), Some(&mut callback));
        let definitions = definitions_in(parser.reference_definitions(), base);
        let mut reading = Reading::new(body, base);
        let mut read_as_math = vec![false; math.len()];
        let mut events = parser.into_offset_iter();
        while let Some((event, range)) = events.next() {
            let block = matches!(event, Event::Start(Start::HtmlBlock))
                .then(|| math.binary_search_by_key(&range.start, |block| block.start));
            if let Some(Ok(index)) = block {
                read_as_math[index] = range.end >= math[index].end;
                reading.settle();
                let range = reading.in_text(&range);
                reading.made.leaf(Kind::MathBlock, range, None);
                events.find(|(event, _)| *event == Event::End(TagEnd::HtmlBlock));
            } else if matches!(event, Event::Start(Start::Paragraph))
                && math::is_between_dollars(&body[range.clone()])
            {
                let inside = events
                    .by_ref()
                    .take_while(|(event, _)| *event != Event::End(TagEnd::Paragraph))
                    .collect();
                reading.paragraph(&range, inside);
            } else {
                reading.event(event, range);
            }
        }
        extend_collapsed(reading.made.nodes_mut(), text);
        let misread = math
            .iter()
            .zip(read_as_math)
            .filter(|&(_, is_math)| !is_math)
            .map(|(block, _)| block.start)
            .collect();
        (
            Self {
                made: reading.made.finish(),
                definitions,
                undefined_references: broken.into_inner(),
            },
            misread,
        )
    }
}

impl Deref for Tree {
    type Target = tree::Tree<Kind>;

    fn deref(&self) -> &Self::Target {
        &self.made
    }
}

#[cfg(test)]
mod tests {
    use super::{Kind, Tag, Tree};

    #[test]
    fn tells_the_two_forms_of_a_heading_apart() {
        for (text, is_setext) in [
            ("# a", false),
            ("#\ta", false),
            ("#", false),
            ("  ## a", false),
            ("> # a", false),
            ("a\n===", true),
            ("#a\n===", true),
            ("  #a\n  ---", true),
            ("####### a\n===", true),
            ("> #a\n> ===", true),
            ("#\u{a0}a\n===", true),
        ] {
            let setext: Vec<bool> = Tree::parse(text, 0)
                .nodes
                .iter()
                .filter_map(|node| match node.kind {
                    Kind::Heading { setext, .. } => Some(setext),
                    _ => None,
                })
                .collect();
            assert_eq!(setext, vec![is_setext], "{text:?}");
        }
    }

    #[test]
    fn two_spaces_or_a_backslash_break_a_line() {
        for (text, breaks) in [
            ("a  \nb", true),
            ("a\\\nb", true),
            ("a\t  \r\nb", true),
            ("> a   \n> b", true),
            ("a \t\nb", false),
            ("a  \t\nb", false),
            ("a\nb", false),
        ] {
            let tree = Tree::parse(text, 0);
            assert_eq!(
                tree.iter()
                    .any(|(_, node)| matches!(node.kind, Kind::HardBreak)),
                breaks,
                "{text:?}"
            );
        }
    }

    #[test]
    fn keeps_the_parsed_text_only_where_it_differs_from_the_source() {
        for (text, parsed) in [
            ("a", vec![None]),
            ("a &amp; b", vec![None, Some("&"), None]),
            ("\\`a", vec![None, None]),
            ("`a`", vec![Some("a")]),
            ("`` `a` ``", vec![Some("`a`")]),
            ("| `a\\|b` |\n|-|", vec![Some("a|b")]),
            ("$$\nx?\n$$\n\na?", vec![None]),
            (
                "a $b$ &amp; $c$",
                vec![None, None, None, Some("&"), None, None],
            ),
            ("> $a\n> b$", vec![Some("$a\nb$")]),
            ("> <b\n> c>", vec![Some("<b\nc>")]),
        ] {
            let tree = Tree::parse(text, 0);
            let found: Vec<Option<&str>> = tree
                .of([Tag::Text, Tag::Code, Tag::Math, Tag::InlineHtml])
                .map(|(id, _)| tree.parsed_text(id))
                .collect();
            assert_eq!(found, parsed, "{text:?}");
        }
    }

    #[test]
    fn a_marked_text_ends_at_its_mark() {
        for written in ["*a*", "**a**", "~~a~~", "`a`", "**`a`**"] {
            for text in [
                format!("# {written}\t\n"),
                format!("# {written} \t \n"),
                format!("{written}\t\n"),
            ] {
                let tree = Tree::parse(&text, 0);
                let marked = [Tag::Emphasis, Tag::Strong, Tag::Strikethrough, Tag::Code];
                let (_, first) = tree.of(marked).next().expect("a marked text");
                assert_eq!(&text[first.start..first.end], written, "{text:?}");
            }
        }
    }

    #[test]
    fn a_list_and_its_items_start_at_a_marker() {
        for text in [
            "- a\n\t- b\n\t- c\n",
            "1.\ta\n\n\t- b\n\n\t\tc\n\t- d\n",
            "> - a\n>\t- b\n",
            "- a\n\n  \t+ b\n",
            "- a\n  - b\n",
            "  * a\n* b\n",
        ] {
            let tree = Tree::parse(text, 0);
            let is_marker = |c: char| matches!(c, '-' | '+' | '*' | '1');
            let markers = text.matches(is_marker).count();
            assert_eq!(tree.of(Tag::ListItem).count(), markers, "{text:?}");
            for (id, node) in tree.of([Tag::List, Tag::ListItem]) {
                assert!(
                    text[node.start..].starts_with(is_marker),
                    "{text:?} {id} {}",
                    node.start
                );
            }
        }
    }

    fn outline(tree: &Tree, id: u32) -> String {
        let node = tree.node(id);
        let kind = format!("{:?}", node.kind);
        let name = kind.split([' ', '{']).next().unwrap_or_default().to_owned();
        let parts: Vec<String> = tree.children(id).map(|(at, _)| outline(tree, at)).collect();
        if parts.is_empty() {
            return name;
        }
        format!("{name}({})", parts.join(" "))
    }

    #[test]
    fn reads_what_stands_around_a_math_block() {
        const LINK: &str = "Paragraph(Link(Text))";
        for (text, expected) in [
            ("$$\nx\n$$\n[a](b)\n", format!("MathBlock {LINK}")),
            ("[a](b)\n$$\nx\n$$\n", format!("{LINK} MathBlock")),
            ("$$\n\n?>\n[a](b)\n$$\n[a](b)", format!("MathBlock {LINK}")),
            (
                "$$\n[a](b)\n\n[a](b)\n",
                format!("Paragraph(Text SoftBreak Link(Text)) {LINK}"),
            ),
            (
                "$$\nx\n$$$\n[a](b)\n$$\n[a](b)\n",
                "MathBlock Paragraph(Link(Text) SoftBreak Text SoftBreak Link(Text))".to_owned(),
            ),
            (
                "> $$\n> x\n\n[a](b)\n",
                format!("BlockQuote(Paragraph(Text SoftBreak Text)) {LINK}"),
            ),
            (
                "> $$\n> x\n> $$\n> [a](b)\n",
                format!("BlockQuote(MathBlock {LINK})"),
            ),
            (
                "- $$\n  x\n- [a](b)\n",
                "List(ListItem(Text SoftBreak Text) ListItem(Link(Text)))".to_owned(),
            ),
            (
                "1.  a\n\n    $$\n    x\n    $$\n    [a](b)\n",
                format!("List(ListItem(Paragraph(Text) MathBlock {LINK}))"),
            ),
            (
                "- ```sh\n  $$\n  ```\n\n[a](b)\n",
                format!("List(ListItem(CodeBlock(Text))) {LINK}"),
            ),
            ("    $$\n\n[a](b)\n", format!("CodeBlock(Text) {LINK}")),
            ("$$1\n+ 2\n+ 3$$\n\n[a](b)\n", format!("MathBlock {LINK}")),
            (
                "$$ a\n\n[a](b)\n\n$$\n",
                format!("Paragraph(Text) {LINK} Paragraph(Text)"),
            ),
            (
                "- $$\n  x\n- $$\n  y\n  $$\n",
                "List(ListItem(Text SoftBreak Text) ListItem(MathBlock))".to_owned(),
            ),
            (
                "<div>\n$$\n</div>\n\n[a](b)\n",
                format!("HtmlBlock(Html Html Html) {LINK}"),
            ),
        ] {
            let tree = Tree::parse(text, 0);
            assert_eq!(
                outline(&tree, 0),
                format!("Document({expected})"),
                "{text:?}"
            );
        }
    }

    #[test]
    fn a_document_of_math_that_never_closes_is_read() {
        for item in [
            "- $$\n",
            "> $$\n\n",
            "- a\n\n  $$\n\n",
            "    $$\n\nx\n\n",
            "- $$ a\n  $$ a\n",
        ] {
            let text = format!("{}z $$\n\n[a](b)\n", item.repeat(2_000));
            let tree = Tree::parse(&text, 0);
            assert_eq!(tree.of(Tag::Link).count(), 1, "{item:?}");
        }
    }

    #[test]
    fn a_math_block_ends_with_its_closing_line() {
        for (base, text, math) in [
            (0, "a\n\n$$\nx\n$$\nb\n", "$$\nx\n$$"),
            (0, "> a\n> $$\n> x\n> $$\n", "$$\n> x\n> $$"),
            (0, "$$ x\n+ y $$\n", "$$ x\n+ y $$"),
            (13, "---\na: 1\n---\n$$\nx\n$$", "$$\nx\n$$"),
        ] {
            let written: Vec<&str> = Tree::parse(text, base)
                .nodes
                .iter()
                .filter(|node| matches!(node.kind, Kind::MathBlock))
                .map(|node| text[node.start..node.end].trim_end())
                .collect();
            assert_eq!(written, vec![math], "{text:?}");
        }
    }
}
