use std::collections::HashMap;
use std::hash::Hash;

use super::written::Edit;

const MOST_GROUPS: usize = 8;

pub trait Meaning: PartialEq {
    type Said<'a>: Eq + Hash
    where
        Self: 'a;

    fn said(&self, place_of: impl Fn(usize) -> usize) -> Vec<(usize, Self::Said<'_>)>;
}

#[derive(Debug, Clone, Copy)]
pub struct Change<'a> {
    pub edit: &'a Edit,
    pub keeps_meaning: bool,
}

struct Shift {
    from: usize,
    to: usize,
    original: usize,
}

fn shifts(made: &[&Edit]) -> Vec<Shift> {
    let mut removed = 0;
    let mut added = 0;
    made.iter()
        .map(|edit| {
            let from = edit.start + added - removed;
            added += edit.text.len();
            removed += edit.end - edit.start;
            Shift {
                from,
                to: from + edit.text.len(),
                original: edit.end,
            }
        })
        .collect()
}

fn original_place(shifts: &[Shift], place: usize) -> usize {
    let next = shifts.partition_point(|shift| shift.from <= place);
    shifts[..next]
        .last()
        .map_or(place, |last| last.original + place.saturating_sub(last.to))
}

fn place_after(made: &[&Edit], place: usize) -> usize {
    let next = made.partition_point(|edit| edit.start <= place);
    made[..next]
        .last()
        .map_or(place, |last| last.end.max(place))
}

fn strays<M: Meaning>(original: &M, fixed: &M, made: &[&Edit]) -> Vec<usize> {
    let shifts = shifts(made);
    let mut counts: HashMap<(usize, M::Said<'_>), isize> = HashMap::new();
    for one in original.said(|place| place_after(made, place)) {
        *counts.entry(one).or_default() += 1;
    }
    for one in fixed.said(|place| original_place(&shifts, place)) {
        *counts.entry(one).or_default() -= 1;
    }
    let mut places: Vec<usize> = counts
        .into_iter()
        .filter(|&(_, count)| count != 0)
        .map(|((place, _), _)| place)
        .collect();
    places.sort_unstable();
    places.dedup();
    places
}

struct Checked<'a, M, R> {
    text: &'a str,
    edits: &'a [&'a Edit],
    meaning: &'a M,
    read: R,
    kept: Vec<usize>,
}

impl<M: Meaning, R: Fn(&str) -> M> Checked<'_, M, R> {
    fn with_kept(&self, given: &[usize]) -> Vec<usize> {
        let mut together = [&self.kept, given].concat();
        together.sort_unstable();
        together
    }

    fn fixed(&self, made: &[usize]) -> M {
        let mut fixed = String::with_capacity(self.text.len());
        let mut at = 0;
        for edit in made.iter().map(|&index| self.edits[index]) {
            fixed.push_str(&self.text[at..edit.start]);
            fixed.push_str(&edit.text);
            at = edit.end;
        }
        fixed.push_str(&self.text[at..]);
        (self.read)(&fixed)
    }

    fn nearest(&self, given: &[usize], place: usize) -> usize {
        let next = given.partition_point(|&index| self.edits[index].start <= place);
        let before = next.checked_sub(1).map(|at| given[at]);
        let after = given.get(next).copied();
        match (before, after) {
            (Some(before), Some(after)) => {
                let behind = place.saturating_sub(self.edits[before].end);
                if behind <= self.edits[after].start - place {
                    before
                } else {
                    after
                }
            }
            (before, after) => before.or(after).expect("an edit is given"),
        }
    }

    fn bisect(&mut self, given: &[usize]) -> Vec<usize> {
        if given.len() < 2 {
            return given.to_vec();
        }
        let mut refused = Vec::new();
        for half in given.chunks(given.len().div_ceil(2)) {
            let together = self.with_kept(half);
            if self.fixed(&together) == *self.meaning {
                self.kept = together;
            } else {
                refused.extend(self.bisect(half));
            }
        }
        refused
    }

    fn sift(&mut self, given: &[usize]) -> Vec<usize> {
        let mut trying = given.to_vec();
        let mut refused = Vec::new();
        let mut most = usize::MAX;
        while !trying.is_empty() {
            let together = self.with_kept(&trying);
            let fixed = self.fixed(&together);
            if fixed == *self.meaning {
                self.kept = together;
                break;
            }
            let made: Vec<&Edit> = together.iter().map(|&index| self.edits[index]).collect();
            let places = strays(self.meaning, &fixed, &made);
            if places.is_empty() || places.len() > most / 2 {
                refused.extend(self.bisect(&trying));
                break;
            }
            most = places.len();
            let mut blamed: Vec<usize> = places
                .iter()
                .map(|&place| self.nearest(&trying, place))
                .collect();
            blamed.sort_unstable();
            blamed.dedup();
            trying.retain(|index| blamed.binary_search(index).is_err());
            refused.extend(blamed);
        }
        refused.sort_unstable();
        refused
    }

    fn check(&mut self, given: &[usize]) -> Vec<usize> {
        let held = self.sift(given);
        if given.len() == 1 {
            return held;
        }
        let mut refused = Vec::new();
        for first in 0..MOST_GROUPS.min(held.len()) {
            let apart: Vec<usize> = held
                .iter()
                .copied()
                .skip(first)
                .step_by(MOST_GROUPS)
                .collect();
            let blamed = self.sift(&apart);
            refused.extend(if blamed.len() <= MOST_GROUPS {
                self.bisect(&blamed)
            } else {
                blamed
            });
        }
        refused.sort_unstable();
        refused
    }
}

fn made_together(edits: &[&Edit], waiting: &[usize]) -> Vec<usize> {
    let mut last = None;
    let mut made = Vec::new();
    for &index in waiting {
        if last.is_none_or(|last| edits[index].start > last) {
            last = Some(edits[index].end);
            made.push(index);
        }
    }
    made
}

pub fn refused<M: Meaning>(
    text: &str,
    changes: &[Change<'_>],
    original: &M,
    read: impl Fn(&str) -> M,
) -> Vec<usize> {
    let mut order: Vec<usize> = (0..changes.len()).collect();
    order.sort_by_key(|&index| (changes[index].edit.start, changes[index].edit.end));
    let edits: Vec<&Edit> = order.iter().map(|&index| changes[index].edit).collect();
    let mut checked = Checked {
        text,
        edits: &edits,
        meaning: original,
        read,
        kept: Vec::new(),
    };
    let mut dropped = Vec::new();
    let mut waiting: Vec<usize> = (0..edits.len()).collect();
    while !waiting.is_empty() {
        let made = made_together(&edits, &waiting);
        checked.kept.clear();
        let layout: Vec<usize> = made
            .iter()
            .copied()
            .filter(|&at| changes[order[at]].keeps_meaning)
            .collect();
        let refused = checked.check(&layout);
        let done = if refused.is_empty() { &made } else { &refused };
        waiting.retain(|at| done.binary_search(at).is_err());
        dropped.extend(refused);
    }
    let mut refused: Vec<usize> = dropped.into_iter().map(|at| order[at]).collect();
    refused.sort_unstable();
    refused
}

#[cfg(test)]
mod tests {
    use std::cell::Cell;

    use super::{Change, Meaning, refused};
    use crate::tree::Edit;

    #[derive(PartialEq, Eq)]
    struct Words(Vec<(usize, String)>);

    impl Words {
        fn of(text: &str) -> Self {
            let mut from = 0;
            let words = text.split(' ').filter_map(|word| {
                let at = from;
                from += word.len() + 1;
                (!word.is_empty()).then(|| (at, word.to_owned()))
            });
            Self(words.collect())
        }
    }

    struct Spoken(Words);

    impl PartialEq for Spoken {
        fn eq(&self, other: &Self) -> bool {
            let said = |words: &Words| -> Vec<String> {
                words.0.iter().map(|(_, word)| word.clone()).collect()
            };
            said(&self.0) == said(&other.0)
        }
    }

    impl Meaning for Spoken {
        type Said<'a> = &'a str;

        fn said(&self, place_of: impl Fn(usize) -> usize) -> Vec<(usize, &str)> {
            self.0
                .0
                .iter()
                .map(|(at, word)| (place_of(*at), word.as_str()))
                .collect()
        }
    }

    fn removal(start: usize, end: usize) -> Edit {
        Edit {
            start,
            end,
            text: String::new(),
        }
    }

    fn refused_in(text: &str, edits: &[Edit], keeps_meaning: bool) -> (Vec<usize>, usize) {
        let readings = Cell::new(0);
        let changes: Vec<Change<'_>> = edits
            .iter()
            .map(|edit| Change {
                edit,
                keeps_meaning,
            })
            .collect();
        let found = refused(text, &changes, &Spoken(Words::of(text)), |fixed| {
            readings.set(readings.get() + 1);
            Spoken(Words::of(fixed))
        });
        (found, readings.get())
    }

    #[test]
    fn only_the_edits_that_change_the_meaning_are_refused() {
        let edits = [removal(7, 8), removal(1, 2), removal(4, 5)];
        assert_eq!(refused_in("a  b c  d", &edits, true).0, [2]);
        assert_eq!(refused_in("a  b c  d", &edits, false).0, [0; 0]);
    }

    #[test]
    fn many_refused_edits_are_found_in_few_readings() {
        let text = "a b  ".repeat(1000);
        let edits: Vec<Edit> = (0..1000)
            .flat_map(|nth| {
                [
                    removal(nth * 5 + 1, nth * 5 + 2),
                    removal(nth * 5 + 3, nth * 5 + 4),
                ]
            })
            .collect();
        let (found, readings) = refused_in(&text, &edits, true);
        assert_eq!(found, (0..2000).step_by(2).collect::<Vec<_>>());
        assert!(readings <= 20, "{readings}");
    }
}
