use vpa_lintframe::tree::{self, Span, whole};

vpa_lintframe::choices! {
    pub enum LinkKind {
        Inline,
        Reference,
        Collapsed,
        Shortcut,
        Autolink,
        Email,
    }
}

vpa_lintframe::kinds! {
    pub enum Kind, Tag {
        Document { front_matter: Option<Span> },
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
        Text as whole,
        Code as whole,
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
}

pub type Kinds = tree::Kinds<Tag>;
