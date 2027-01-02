pub fn narrow<Narrow: TryFrom<usize>>(value: usize) -> Narrow {
    let Ok(narrow) = Narrow::try_from(value) else {
        panic!("{value} is more than an addon hands to JavaScript")
    };
    narrow
}
