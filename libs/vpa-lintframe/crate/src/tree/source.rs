use memchr::memchr_iter;

#[derive(Debug)]
pub struct Source {
    pub text: String,
    pub line_starts: Vec<usize>,
}

impl Source {
    #[must_use]
    pub fn new(raw: &str) -> Self {
        Self::of(normalized(raw))
    }

    #[must_use]
    pub fn of(text: String) -> Self {
        let line_starts = std::iter::once(0)
            .chain(memchr_iter(b'\n', text.as_bytes()).map(|at| at + 1))
            .collect();
        Self { text, line_starts }
    }

    #[must_use]
    pub const fn line_count(&self) -> usize {
        self.line_starts.len()
    }

    #[must_use]
    pub fn line_range(&self, index: usize) -> (usize, usize) {
        let start = self.line_starts[index];
        let end = self
            .line_starts
            .get(index + 1)
            .map_or(self.text.len(), |next| next - 1);
        (start, end)
    }

    #[must_use]
    pub fn line(&self, index: usize) -> &str {
        let (start, end) = self.line_range(index);
        &self.text[start..end]
    }

    #[must_use]
    pub fn line_of(&self, offset: usize) -> usize {
        self.line_starts.partition_point(|&start| start <= offset) - 1
    }
}

#[must_use]
pub fn normalized(raw: &str) -> String {
    let text = raw.strip_prefix('\u{feff}').unwrap_or(raw);
    if memchr::memchr(b'\r', text.as_bytes()).is_some() {
        text.replace("\r\n", "\n").replace('\r', "\n")
    } else {
        text.to_owned()
    }
}

#[cfg(test)]
mod tests {
    use super::Source;

    #[test]
    fn a_text_is_read_without_its_mark_and_with_one_kind_of_line_break() {
        let source = Source::new("\u{feff}a\r\nbc\rd\n");
        assert_eq!(source.text, "a\nbc\nd\n");
        assert_eq!(source.line_count(), 4);
        assert_eq!(
            [0, 1, 2, 3].map(|index| source.line(index)),
            ["a", "bc", "d", ""]
        );
        assert_eq!(
            [0, 1, 2, 4, 7].map(|at| source.line_of(at)),
            [0, 0, 1, 1, 3]
        );
    }
}
