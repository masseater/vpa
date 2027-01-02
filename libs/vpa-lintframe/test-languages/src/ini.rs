use std::ops::Range;

use vpa_lintframe::tree::{
    Builder, Document, Language, NodeId, Shape, Shaped, Source, SyntaxError,
};

vpa_lintframe::choices! {
    pub enum Quotes { None, DoubleQuotes }
}

vpa_lintframe::kinds! {
    pub enum Kind, Tag {
        Document,
        Section { name: String },
        Entry { key: String, line: u32, before: Option<NodeId>, quotes: Quotes } as inside,
    }
}

fn inside(kind: &Kind, range: Range<usize>) -> Range<usize> {
    match kind {
        Kind::Entry { key, quotes, .. } => {
            let width = usize::from(*quotes == Quotes::DoubleQuotes);
            range.start + key.len() + 1 + width..range.end - width
        }
        _ => range,
    }
}

pub struct Ini;

impl Language for Ini {
    const NAME: &'static str = "ini";
    const EXTENSIONS: &'static [&'static str] = &["ini", "config.conf"];
    type Document = Document<Kind>;

    fn kinds() -> Vec<Shape> {
        Kind::shapes()
    }

    fn read(raw: &str) -> Result<Self::Document, SyntaxError> {
        let source = Source::new(raw);
        let mut tree = Builder::new(Kind::Document, 0..source.text.len(), source.line_count());
        let mut before = None;
        for (index, &start) in source.line_starts.iter().enumerate() {
            let line = source.line(index);
            let range = start..start + line.len();
            if let Some(name) = line
                .strip_prefix('[')
                .and_then(|rest| rest.strip_suffix(']'))
            {
                tree.close();
                tree.open(
                    Kind::Section {
                        name: name.to_owned(),
                    },
                    range,
                );
            } else if let Some((key, value)) = line.split_once('=') {
                let parsed = value.contains("\\n").then(|| value.replace("\\n", "\n"));
                let quotes = if value.len() > 1 && value.starts_with('"') && value.ends_with('"') {
                    Quotes::DoubleQuotes
                } else {
                    Quotes::None
                };
                let line = u32::try_from(index + 1).expect("a file has fewer than 2^32 lines");
                let key = key.to_owned();
                let entry = Kind::Entry {
                    key,
                    line,
                    before,
                    quotes,
                };
                before = Some(NodeId(tree.leaf(entry, range, parsed)));
            } else if !line.is_empty() {
                assert_ne!(line, "break the parser");
                let message = "Write an entry as key=value".to_owned();
                return Err(SyntaxError { at: start, message });
            }
        }
        let tree = tree.finish();
        Ok(Document { source, tree })
    }
}
