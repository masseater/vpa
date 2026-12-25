use std::any::Any;
use std::cell::{Cell, RefCell};
use std::fmt::{self, Display, Formatter};
use std::marker::PhantomData;

use serde::de::{
    DeserializeOwned, DeserializeSeed, Deserializer, EnumAccess, Error, MapAccess, SeqAccess,
    VariantAccess, Visitor,
};
use serde::{Deserialize, Serialize, forward_to_deserialize_any};
use serde_json::{Map, Value};

type Names = &'static [&'static str];

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(untagged)]
enum Step {
    Name(String),
    Index(usize),
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
enum Told {
    Takes(Names),
    Missing(&'static str),
    Reason(String),
}

#[derive(Debug, Serialize)]
pub struct Misfit {
    at: Vec<Step>,
    #[serde(flatten)]
    told: Told,
}

#[derive(Debug)]
struct Refused(Option<Told>);

impl Display for Refused {
    fn fmt(&self, formatter: &mut Formatter<'_>) -> fmt::Result {
        write!(formatter, "{:?}", self.0)
    }
}

impl std::error::Error for Refused {}

impl Error for Refused {
    fn custom<Message: Display>(message: Message) -> Self {
        Self(Some(Told::Reason(message.to_string())))
    }

    fn missing_field(field: &'static str) -> Self {
        Self(Some(Told::Missing(field)))
    }
}

#[derive(Default)]
struct Notes {
    unread: RefCell<Vec<(Vec<Step>, Option<Told>)>>,
    names: Cell<Option<Names>>,
}

impl Notes {
    fn add(&self, at: Vec<Step>, told: Option<Told>) {
        self.unread.borrow_mut().push((at, told));
    }

    fn has(&self, at: &[Step]) -> bool {
        self.unread.borrow().iter().any(|(place, _)| place == at)
    }

    fn has_inside(&self, at: &[Step]) -> bool {
        let unread = self.unread.borrow();
        unread.iter().any(|(place, _)| place.starts_with(at))
    }

    fn count(&self) -> usize {
        self.unread.borrow().len()
    }

    fn misfits(self) -> Vec<Misfit> {
        let unread = self.unread.into_inner().into_iter();
        unread
            .filter_map(|(at, told)| told.map(|told| Misfit { at, told }))
            .collect()
    }
}

#[derive(Clone)]
struct Reader<'given> {
    written: Option<&'given Value>,
    at: Vec<Step>,
    notes: &'given Notes,
}

impl<'given> Reader<'given> {
    fn at(at: Vec<Step>, written: Option<&'given Value>, notes: &'given Notes) -> Self {
        Self {
            written: written.filter(|_| !notes.has(&at)),
            at,
            notes,
        }
    }

    fn inside(&self, step: Step, written: Option<&'given Value>) -> Self {
        let mut at = self.at.clone();
        at.push(step);
        Self::at(at, written, self.notes)
    }

    fn field(&self, name: &str, written: Option<&'given Value>) -> Self {
        self.inside(Step::Name(name.to_owned()), written)
    }

    fn note(&self, refused: Refused) -> Refused {
        let mut at = self.at.clone();
        match refused.0.filter(|_| self.written.is_some()) {
            Some(Told::Missing(field)) => {
                at.push(Step::Name(field.to_owned()));
                self.notes.add(at, Some(Told::Missing(field)));
            }
            Some(told) => {
                let everything_inside_fits = !self.notes.has_inside(&at);
                self.notes.add(at, everything_inside_fits.then_some(told));
            }
            None => {}
        }
        Refused(None)
    }

    fn read<Seed: DeserializeSeed<'given>>(self, seed: Seed) -> Result<Seed::Value, Refused> {
        let place = self.clone();
        seed.deserialize(self)
            .map_err(|refused| place.note(refused))
    }

    fn refuse_unknown(&self, given: &Map<String, Value>, names: Names) {
        for name in given.keys().filter(|name| !names.contains(&name.as_str())) {
            let unknown = self.field(name, None);
            if !self.notes.has(&unknown.at) {
                self.notes.add(unknown.at, Some(Told::Takes(names)));
            }
        }
    }

    fn fields(&self, given: &'given Map<String, Value>, names: Names) -> Entries<'given> {
        let written = names.iter().filter_map(|&name| {
            let field = self.field(name, given.get(name));
            let is_read = given.contains_key(name) || self.notes.has(&field.at);
            is_read.then_some((name, field))
        });
        Entries::new(written.collect(), true)
    }
}

type Entry<'given> = (&'given str, Reader<'given>);

struct Entries<'given> {
    left: std::vec::IntoIter<Entry<'given>>,
    value: Option<Reader<'given>>,
    are_fields: bool,
}

impl<'given> Entries<'given> {
    fn new(entries: Vec<Entry<'given>>, are_fields: bool) -> Self {
        Self {
            left: entries.into_iter(),
            value: None,
            are_fields,
        }
    }
}

impl<'given> MapAccess<'given> for Entries<'given> {
    type Error = Refused;

    fn next_key_seed<Seed: DeserializeSeed<'given>>(
        &mut self,
        seed: Seed,
    ) -> Result<Option<Seed::Value>, Refused> {
        let Some((name, value)) = self.left.next() else {
            return Ok(None);
        };
        self.value = Some(value);
        let is_field = self.are_fields;
        seed.deserialize(Word { name, is_field }).map(Some)
    }

    fn next_value_seed<Seed: DeserializeSeed<'given>>(
        &mut self,
        seed: Seed,
    ) -> Result<Seed::Value, Refused> {
        self.value
            .take()
            .ok_or_else(|| Refused::custom("a value was asked before its name"))?
            .read(seed)
    }
}

struct Items<'given> {
    list: Reader<'given>,
    written: Option<&'given [Value]>,
    count: usize,
    next: usize,
}

impl<'given> SeqAccess<'given> for Items<'given> {
    type Error = Refused;

    fn next_element_seed<Seed: DeserializeSeed<'given>>(
        &mut self,
        seed: Seed,
    ) -> Result<Option<Seed::Value>, Refused> {
        if self.next == self.count {
            return Ok(None);
        }
        let written = self.written.and_then(|items| items.get(self.next));
        let item = self.list.inside(Step::Index(self.next), written);
        self.next += 1;
        item.read(seed).map(Some)
    }
}

struct Word<'given> {
    name: &'given str,
    is_field: bool,
}

impl<'given> Word<'given> {
    const fn variant(name: &'given str) -> Self {
        Self {
            name,
            is_field: true,
        }
    }

    fn holds_a_value<Given>(&self) -> Result<Given, Refused> {
        Err(Refused::custom(format!("{} stands for a value", self.name)))
    }
}

impl<'given> Deserializer<'given> for Word<'given> {
    type Error = Refused;

    fn deserialize_any<Visit: Visitor<'given>>(
        self,
        visitor: Visit,
    ) -> Result<Visit::Value, Refused> {
        visitor.visit_str(self.name)
    }

    fn deserialize_identifier<Visit: Visitor<'given>>(
        self,
        visitor: Visit,
    ) -> Result<Visit::Value, Refused> {
        if self.is_field {
            return visitor.visit_str(self.name);
        }
        Err(Refused::custom(
            "the rule declares a type that flattens another one here, which hides unknown names",
        ))
    }

    fn deserialize_enum<Visit: Visitor<'given>>(
        self,
        _: &'static str,
        _: Names,
        visitor: Visit,
    ) -> Result<Visit::Value, Refused> {
        visitor.visit_enum(Word::variant(self.name))
    }

    forward_to_deserialize_any! {
        <Visit: Visitor<'given>>
        bool i8 i16 i32 i64 i128 u8 u16 u32 u64 u128 f32 f64 char str string bytes byte_buf option
        unit unit_struct newtype_struct seq tuple tuple_struct map struct ignored_any
    }
}

impl<'given> EnumAccess<'given> for Word<'given> {
    type Error = Refused;
    type Variant = Self;

    fn variant_seed<Seed: DeserializeSeed<'given>>(
        self,
        seed: Seed,
    ) -> Result<(Seed::Value, Self), Refused> {
        let variant = seed.deserialize(Word::variant(self.name))?;
        Ok((variant, self))
    }
}

impl<'given> VariantAccess<'given> for Word<'given> {
    type Error = Refused;

    fn unit_variant(self) -> Result<(), Refused> {
        Ok(())
    }

    fn newtype_variant_seed<Seed: DeserializeSeed<'given>>(
        self,
        _: Seed,
    ) -> Result<Seed::Value, Refused> {
        self.holds_a_value()
    }

    fn tuple_variant<Visit: Visitor<'given>>(
        self,
        _: usize,
        _: Visit,
    ) -> Result<Visit::Value, Refused> {
        self.holds_a_value()
    }

    fn struct_variant<Visit: Visitor<'given>>(
        self,
        _: Names,
        _: Visit,
    ) -> Result<Visit::Value, Refused> {
        self.holds_a_value()
    }
}

fn holds_an_object(value: &Value) -> bool {
    match value {
        Value::Object(_) => true,
        Value::Array(items) => items.iter().any(holds_an_object),
        _ => false,
    }
}

macro_rules! leaves {
    ($($method:ident: $visit:ident($($blank:expr)?)),* $(,)?) => {
        $(fn $method<Visit: Visitor<'given>>(self, visitor: Visit) -> Result<Visit::Value, Refused> {
            match self.written {
                Some(value) => value.$method(visitor).map_err(Refused::custom),
                None => visitor.$visit($($blank)?),
            }
        })*
    };
}

impl<'given> Deserializer<'given> for Reader<'given> {
    type Error = Refused;

    leaves!(
        deserialize_bool: visit_bool(true),
        deserialize_i8: visit_u64(1),
        deserialize_i16: visit_u64(1),
        deserialize_i32: visit_u64(1),
        deserialize_i64: visit_u64(1),
        deserialize_u8: visit_u64(1),
        deserialize_u16: visit_u64(1),
        deserialize_u32: visit_u64(1),
        deserialize_u64: visit_u64(1),
        deserialize_f32: visit_f64(1.0),
        deserialize_f64: visit_f64(1.0),
        deserialize_char: visit_char('a'),
        deserialize_str: visit_str(""),
        deserialize_string: visit_str(""),
        deserialize_bytes: visit_bytes(&[]),
        deserialize_byte_buf: visit_bytes(&[]),
        deserialize_identifier: visit_str(""),
        deserialize_unit: visit_unit(),
        deserialize_ignored_any: visit_unit(),
    );

    fn deserialize_any<Visit: Visitor<'given>>(
        self,
        visitor: Visit,
    ) -> Result<Visit::Value, Refused> {
        match self.written {
            Some(value) if holds_an_object(value) => Err(Refused::custom(
                "the rule declares a type that does not say which names an object takes here",
            )),
            Some(value) => value.deserialize_any(visitor).map_err(Refused::custom),
            None => visitor.visit_unit(),
        }
    }

    fn deserialize_option<Visit: Visitor<'given>>(
        self,
        visitor: Visit,
    ) -> Result<Visit::Value, Refused> {
        match self.written {
            Some(_) => visitor.visit_some(self),
            None => visitor.visit_none(),
        }
    }

    fn deserialize_unit_struct<Visit: Visitor<'given>>(
        self,
        _: &'static str,
        visitor: Visit,
    ) -> Result<Visit::Value, Refused> {
        self.deserialize_unit(visitor)
    }

    fn deserialize_newtype_struct<Visit: Visitor<'given>>(
        self,
        _: &'static str,
        visitor: Visit,
    ) -> Result<Visit::Value, Refused> {
        visitor.visit_newtype_struct(self)
    }

    fn deserialize_seq<Visit: Visitor<'given>>(
        self,
        visitor: Visit,
    ) -> Result<Visit::Value, Refused> {
        self.deserialize_tuple(0, visitor)
    }

    fn deserialize_tuple<Visit: Visitor<'given>>(
        self,
        length: usize,
        visitor: Visit,
    ) -> Result<Visit::Value, Refused> {
        let written = match self.written {
            Some(Value::Array(items)) => Some(items.as_slice()),
            Some(value) => return value.deserialize_seq(visitor).map_err(Refused::custom),
            None => None,
        };
        let count = written.map_or(length, <[Value]>::len);
        if length > 0 && count > length {
            return Err(Refused::invalid_length(count, &visitor));
        }
        visitor.visit_seq(Items {
            list: self,
            written,
            count,
            next: 0,
        })
    }

    fn deserialize_tuple_struct<Visit: Visitor<'given>>(
        self,
        _: &'static str,
        length: usize,
        visitor: Visit,
    ) -> Result<Visit::Value, Refused> {
        self.deserialize_tuple(length, visitor)
    }

    fn deserialize_map<Visit: Visitor<'given>>(
        self,
        visitor: Visit,
    ) -> Result<Visit::Value, Refused> {
        let entries = match self.written {
            Some(Value::Object(given)) => given
                .iter()
                .map(|(name, value)| (name.as_str(), self.field(name, Some(value))))
                .collect(),
            Some(value) => return value.deserialize_map(visitor).map_err(Refused::custom),
            None => Vec::new(),
        };
        visitor.visit_map(Entries::new(entries, false))
    }

    fn deserialize_struct<Visit: Visitor<'given>>(
        self,
        _: &'static str,
        names: Names,
        visitor: Visit,
    ) -> Result<Visit::Value, Refused> {
        if self.at.is_empty() {
            self.notes.names.set(Some(names));
        }
        let fields = match self.written {
            Some(Value::Object(given)) => {
                self.refuse_unknown(given, names);
                self.fields(given, names)
            }
            Some(value) => return value.deserialize_map(visitor).map_err(Refused::custom),
            None => {
                let blank = names.iter().map(|&name| (name, self.field(name, None)));
                Entries::new(blank.collect(), true)
            }
        };
        visitor.visit_map(fields)
    }

    fn deserialize_enum<Visit: Visitor<'given>>(
        self,
        _: &'static str,
        words: Names,
        visitor: Visit,
    ) -> Result<Visit::Value, Refused> {
        match self.written {
            Some(Value::String(word)) => visitor.visit_enum(Word::variant(word)),
            Some(value) => value.deserialize_str(visitor).map_err(Refused::custom),
            None => visitor.visit_enum(Word::variant(words.first().copied().unwrap_or_default())),
        }
    }
}

type Read<Given> = Result<Given, Vec<Misfit>>;

fn read<Given: DeserializeOwned>(value: &Value) -> Read<Given> {
    let notes = Notes::default();
    loop {
        let known = notes.count();
        let given = Reader::at(Vec::new(), Some(value), &notes).read(PhantomData::<Given>);
        match given {
            Ok(given) if notes.count() == 0 => return Ok(given),
            Err(_) if notes.count() > known => {}
            _ => return Err(notes.misfits()),
        }
    }
}

fn names<Given: DeserializeOwned>() -> Option<Names> {
    let notes = Notes::default();
    let blank = Reader::at(Vec::new(), None, &notes);
    drop(Given::deserialize(blank));
    notes.names.get()
}

fn boxed<Given: DeserializeOwned + 'static>(value: &Value) -> Read<Box<dyn Any>> {
    let given: Box<dyn Any> = Box::new(read::<Given>(value)?);
    Ok(given)
}

#[derive(Deserialize)]
struct Nothing {}

#[derive(Clone, Copy, Debug)]
pub struct Options {
    names: fn() -> Option<Names>,
    read: fn(&Value) -> Read<Box<dyn Any>>,
}

impl Options {
    pub const NONE: Self = Self::of::<Nothing>();

    #[must_use]
    pub const fn of<Given: DeserializeOwned + 'static>() -> Self {
        Self {
            names: names::<Given>,
            read: boxed::<Given>,
        }
    }

    pub(crate) fn names(self) -> Option<Names> {
        (self.names)()
    }

    pub(crate) fn read(self, value: &Value) -> Read<Box<dyn Any>> {
        (self.read)(value)
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;
    use std::num::NonZeroU32;

    use serde::Deserialize;
    use serde_json::{Value, json};

    use super::{Options, names, read};

    #[derive(Debug, Deserialize, PartialEq, Eq)]
    #[serde(rename_all = "camelCase")]
    enum Style {
        Dash,
        TwoStars,
    }

    #[derive(Debug, Deserialize, PartialEq, Eq)]
    #[serde(untagged)]
    enum Lines {
        Every(u32),
        PerLevel(Vec<u32>),
    }

    #[derive(Debug, Deserialize, PartialEq, Eq)]
    #[serde(try_from = "String")]
    struct Upper(String);

    impl TryFrom<String> for Upper {
        type Error = String;

        fn try_from(text: String) -> Result<Self, String> {
            if text.chars().all(char::is_uppercase) {
                return Ok(Self(text));
            }
            Err(format!("{text} is not in capitals"))
        }
    }

    #[derive(Debug, Deserialize, PartialEq, Eq)]
    #[serde(rename_all = "camelCase")]
    struct Inner {
        is_deep: bool,
        most: Option<NonZeroU32>,
    }

    #[derive(Debug, Deserialize, PartialEq, Eq)]
    #[serde(rename_all = "camelCase")]
    struct Wanted {
        word: String,
        most: Option<u32>,
        #[serde(default)]
        style_of: Option<Style>,
        inner: Option<Inner>,
        #[serde(default)]
        names: Vec<Upper>,
        pair: Option<(String, bool)>,
        table: Option<BTreeMap<String, i32>>,
        lines: Option<Lines>,
    }

    #[derive(Debug, Deserialize)]
    struct Ends {
        low: u32,
        high: u32,
    }

    #[derive(Debug, Deserialize)]
    #[serde(try_from = "Ends")]
    struct Range;

    impl TryFrom<Ends> for Range {
        type Error = String;

        fn try_from(Ends { low, high }: Ends) -> Result<Self, String> {
            if low < high {
                return Ok(Self);
            }
            Err(format!("{low} is not below {high}"))
        }
    }

    #[derive(Debug, Deserialize)]
    struct Ranged {
        _range: Range,
        _word: String,
    }

    #[derive(Deserialize)]
    struct Nested {
        _word: String,
        _inner: Inner,
        _empty: super::Nothing,
        _last: bool,
    }

    #[derive(Debug, Deserialize)]
    struct Hiding {
        #[serde(flatten)]
        _inner: Inner,
    }

    #[derive(Debug, Deserialize)]
    struct HidingInside {
        _hiding: Hiding,
        _any: Option<Value>,
    }

    fn told<Given: serde::de::DeserializeOwned>(value: &Value) -> Value {
        json!(read::<Given>(value).err().expect("misfits"))
    }

    #[test]
    fn what_fits_is_read() {
        let written = json!({
            "word": "a",
            "most": 3,
            "styleOf": "twoStars",
            "inner": { "isDeep": true, "most": 1 },
            "names": ["A", "B"],
            "pair": ["b", false],
            "table": { "one": -1 },
            "lines": [1, 2],
        });
        let read = read::<Wanted>(&written).expect("it fits");
        assert_eq!(
            read,
            Wanted {
                word: "a".to_owned(),
                most: Some(3),
                style_of: Some(Style::TwoStars),
                inner: Some(Inner {
                    is_deep: true,
                    most: NonZeroU32::new(1),
                }),
                names: vec![Upper("A".to_owned()), Upper("B".to_owned())],
                pair: Some(("b".to_owned(), false)),
                table: Some(BTreeMap::from([("one".to_owned(), -1)])),
                lines: Some(Lines::PerLevel(vec![1, 2])),
            }
        );
    }

    #[test]
    fn what_is_left_out_is_read_as_nothing_or_missing() {
        let read_word = read::<Wanted>(&json!({ "word": "a" })).expect("it fits");
        assert_eq!((read_word.most, read_word.names), (None, Vec::new()));
        assert_eq!(
            told::<Wanted>(&json!({})),
            json!([{ "at": ["word"], "missing": "word" }])
        );
    }

    #[test]
    fn every_misfit_is_told_once_with_its_place() {
        let written = json!({
            "words": "a",
            "most": null,
            "styleOf": "star",
            "inner": { "most": 0, "mots": 1 },
            "names": ["A", "b", 3],
            "pair": ["b", false, 1],
            "table": { "one": 1.5, "two": 2 },
            "lines": { "h1": 1 },
        });
        assert_eq!(
            told::<Wanted>(&written),
            json!([
                {
                    "at": ["words"],
                    "takes": [
                        "word", "most", "styleOf", "inner", "names", "pair", "table", "lines",
                    ],
                },
                { "at": ["most"], "reason": "invalid type: null, expected u32" },
                {
                    "at": ["styleOf"],
                    "reason": "unknown variant `star`, expected `dash` or `twoStars`",
                },
                { "at": ["inner", "mots"], "takes": ["isDeep", "most"] },
                {
                    "at": ["inner", "most"],
                    "reason": "invalid value: integer `0`, expected a nonzero u32",
                },
                { "at": ["inner", "isDeep"], "missing": "isDeep" },
                { "at": ["names", 1], "reason": "b is not in capitals" },
                {
                    "at": ["names", 2],
                    "reason": "invalid type: integer `3`, expected a string",
                },
                {
                    "at": ["pair"],
                    "reason": "invalid length 3, expected a tuple of size 2",
                },
                {
                    "at": ["table", "one"],
                    "reason": "invalid type: floating point `1.5`, expected i32",
                },
                {
                    "at": ["lines"],
                    "reason":
                        "the rule declares a type that does not say which names an object takes here",
                },
                { "at": ["word"], "missing": "word" },
            ])
        );
    }

    #[test]
    fn what_a_type_checks_as_a_whole_is_told_once_everything_inside_it_fits() {
        assert_eq!(
            told::<Ranged>(&json!({ "_range": { "low": "x" }, "_word": 1 })),
            json!([
                {
                    "at": ["_range", "low"],
                    "reason": "invalid type: string \"x\", expected u32",
                },
                { "at": ["_range", "high"], "missing": "high" },
            ])
        );
        assert_eq!(
            told::<Ranged>(&json!({ "_range": { "low": 2, "high": 1, "mid": 0 } })),
            json!([{ "at": ["_range", "mid"], "takes": ["low", "high"] }])
        );
        assert_eq!(
            told::<Ranged>(&json!({ "_range": { "low": 2, "high": 1 } })),
            json!([{ "at": ["_range"], "reason": "2 is not below 1" }])
        );
        assert!(
            read::<Ranged>(&json!({ "_range": { "low": 1, "high": 2 }, "_word": "a" })).is_ok()
        );
    }

    #[test]
    fn a_struct_is_not_read_from_a_list() {
        assert_eq!(
            told::<Wanted>(&json!({ "word": "a", "inner": [true, 1] })),
            json!([{
                "at": ["inner"],
                "reason": "invalid type: sequence, expected struct Inner",
            }])
        );
    }

    #[test]
    fn a_type_that_hides_unknown_names_reads_no_object() {
        assert_eq!(
            told::<HidingInside>(&json!({ "_hiding": { "isDeep": true, "mots": 1 } })),
            json!([{
                "at": ["_hiding"],
                "reason": "the rule declares a type that flattens another one here, \
                    which hides unknown names",
            }])
        );
    }

    #[test]
    fn the_names_of_a_declared_type_are_known_when_it_is_a_struct() {
        assert_eq!(names::<Inner>(), Some(["isDeep", "most"].as_slice()));
        assert_eq!(
            names::<Nested>(),
            Some(["_word", "_inner", "_empty", "_last"].as_slice())
        );
        assert_eq!(names::<Range>(), Some(["low", "high"].as_slice()));
        assert_eq!(Options::NONE.names(), Some([].as_slice()));
        assert_eq!(names::<Hiding>(), None);
        assert_eq!(names::<Lines>(), None);
        assert_eq!(names::<BTreeMap<String, u32>>(), None);
        assert_eq!(names::<Value>(), None);
    }

    #[test]
    fn a_rule_without_options_takes_no_name() {
        assert!(Options::NONE.read(&json!({})).is_ok());
        let misfits = Options::NONE.read(&json!({ "max": 1 })).err();
        assert_eq!(json!(misfits), json!([{ "at": ["max"], "takes": [] }]));
    }
}
