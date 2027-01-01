pub const NONE: u32 = 0;

#[derive(Default)]
pub struct Strings {
    pub spans: Vec<u32>,
    pub blob: Vec<u8>,
}

impl Strings {
    #[must_use]
    pub const fn len(&self) -> usize {
        self.spans.len() / 2
    }

    #[must_use]
    pub const fn is_empty(&self) -> bool {
        self.spans.is_empty()
    }

    pub fn add(&mut self, value: &str) -> u32 {
        let index = self.len() as u32;
        self.spans.push(self.blob.len() as u32);
        self.spans.push(value.len() as u32);
        self.blob.extend_from_slice(value.as_bytes());
        index
    }
}
