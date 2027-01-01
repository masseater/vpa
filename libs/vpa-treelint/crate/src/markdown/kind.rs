use crate::strings::{NONE, Strings};
use crate::tree;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum LinkKind {
    Inline,
    Reference,
    Collapsed,
    Shortcut,
    Autolink,
    Email,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Kind {
    Document,
    Paragraph,
    Heading {
        level: u8,
        setext: bool,
    },
    BlockQuote,
    CodeBlock {
        fenced: bool,
        info: String,
    },
    HtmlBlock,
    List {
        ordered: bool,
        start: Option<u64>,
    },
    ListItem,
    FootnoteDefinition {
        label: String,
    },
    Table,
    TableHead,
    TableRow,
    TableCell,
    Emphasis,
    Strong,
    Strikethrough,
    Link {
        link: LinkKind,
        destination: String,
        title: String,
        label: String,
    },
    Image {
        link: LinkKind,
        destination: String,
        title: String,
        label: String,
    },
    Text,
    Code,
    Html,
    InlineHtml,
    SoftBreak,
    HardBreak,
    ThematicBreak,
    Math {
        display: bool,
    },
    MathBlock,
    FootnoteReference {
        label: String,
    },
    TaskListMarker {
        checked: bool,
    },
    Other,
}

impl Kind {
    #[must_use]
    pub const fn tag(&self) -> Tag {
        match self {
            Self::Document => Tag::Document,
            Self::Paragraph => Tag::Paragraph,
            Self::Heading { .. } => Tag::Heading,
            Self::BlockQuote => Tag::BlockQuote,
            Self::CodeBlock { .. } => Tag::CodeBlock,
            Self::HtmlBlock => Tag::HtmlBlock,
            Self::List { .. } => Tag::List,
            Self::ListItem => Tag::ListItem,
            Self::FootnoteDefinition { .. } => Tag::FootnoteDefinition,
            Self::Table => Tag::Table,
            Self::TableHead => Tag::TableHead,
            Self::TableRow => Tag::TableRow,
            Self::TableCell => Tag::TableCell,
            Self::Emphasis => Tag::Emphasis,
            Self::Strong => Tag::Strong,
            Self::Strikethrough => Tag::Strikethrough,
            Self::Link { .. } => Tag::Link,
            Self::Image { .. } => Tag::Image,
            Self::Text => Tag::Text,
            Self::Code => Tag::Code,
            Self::Html => Tag::Html,
            Self::InlineHtml => Tag::InlineHtml,
            Self::SoftBreak => Tag::SoftBreak,
            Self::HardBreak => Tag::HardBreak,
            Self::ThematicBreak => Tag::ThematicBreak,
            Self::Math { .. } => Tag::Math,
            Self::MathBlock => Tag::MathBlock,
            Self::FootnoteReference { .. } => Tag::FootnoteReference,
            Self::TaskListMarker { .. } => Tag::TaskListMarker,
            Self::Other => Tag::Other,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
#[repr(u8)]
pub enum Tag {
    Document,
    Paragraph,
    Heading,
    BlockQuote,
    CodeBlock,
    HtmlBlock,
    List,
    ListItem,
    FootnoteDefinition,
    Table,
    TableHead,
    TableRow,
    TableCell,
    Emphasis,
    Strong,
    Strikethrough,
    Link,
    Image,
    Text,
    Code,
    Html,
    InlineHtml,
    SoftBreak,
    HardBreak,
    ThematicBreak,
    Math,
    MathBlock,
    FootnoteReference,
    TaskListMarker,
    Other,
}

tree::tagged!(Tag);

pub type Kinds = tree::Kinds<Tag>;

const fn link_code(link: LinkKind) -> u32 {
    match link {
        LinkKind::Inline => 0,
        LinkKind::Reference => 1,
        LinkKind::Collapsed => 2,
        LinkKind::Shortcut => 3,
        LinkKind::Autolink => 4,
        LinkKind::Email => 5,
    }
}

const fn flag(value: bool) -> u32 {
    if value { 1 } else { 0 }
}

fn link_strings(strings: &mut Strings, destination: &str, title: &str, label: &str) -> u32 {
    let first = strings.add(destination);
    strings.add(title);
    strings.add(label);
    first
}

impl tree::Kind for Kind {
    type Tag = Tag;

    fn tag(&self) -> Tag {
        self.tag()
    }

    fn words(&self, parsed: Option<&str>, strings: &mut Strings) -> [u32; 2] {
        match self {
            Self::Text | Self::Code => [parsed.map_or(NONE, |text| strings.add(text) + 1), NONE],
            Self::Heading { level, setext } => [u32::from(*level), flag(*setext)],
            Self::CodeBlock { fenced, info } => [flag(*fenced), strings.add(info)],
            Self::List { ordered, start } => [
                flag(*ordered),
                start.map_or(NONE, |value| {
                    u32::try_from(value.saturating_add(1)).unwrap_or(u32::MAX)
                }),
            ],
            Self::FootnoteDefinition { label } | Self::FootnoteReference { label } => {
                [strings.add(label), NONE]
            }
            Self::Link {
                link,
                destination,
                title,
                label,
            }
            | Self::Image {
                link,
                destination,
                title,
                label,
            } => [
                link_code(*link),
                link_strings(strings, destination, title, label),
            ],
            Self::Math { display: set } | Self::TaskListMarker { checked: set } => {
                [flag(*set), NONE]
            }
            _ => [NONE; 2],
        }
    }
}
