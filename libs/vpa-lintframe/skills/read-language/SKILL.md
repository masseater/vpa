---
name: read-language
description: Use when a linter must check files of a language that no linter reads yet, such as TOML, CSS, shell or a format of its own, and only the parser should have to be written, or when writing rules in TypeScript or Rust that walk a syntax tree with @r_masseater/vpa-lintframe/tree. Covers the Language trait, tree_sitter! for a tree-sitter grammar, kinds! for a parser of one's own, languages!, nativeLanguage, lintTrees, defineRule with createOnce, and the failures about a kind table that does not match or an early use of the context.
---

# read-language

A linter for a language writes its parser. The walk, the places, the findings, the fixes, the cache and the settings come from the frame.

## 前提

- <skill:@r_masseater/vpa-lintframe#write-linter>

## Setup

1. Implement the language in a crate that takes `vpa-lintframe` with the feature `tree`, or `tree-sitter` for a grammar of tree-sitter.

   ```rust
   vpa_lintframe::tree_sitter!(pub Toml, "toml", ["toml"], tree_sitter_toml_ng::LANGUAGE);

   vpa_lintframe::languages!(Toml);
   ```

   The crate is a `cdylib`, as for a Rust rule. `languages!` stands once in it and lists all languages.

2. Name the language in TypeScript.

   ```ts
   import { nativeLanguage } from "@r_masseater/vpa-lintframe/tree";

   export const toml = nativeLanguage({
     native: import.meta.url,
     name: "toml",
     extensions: ["toml"],
   });
   ```

   `native` is the URL of a module or a `Cargo.toml` in the directory of the crate. The addon is built and found as for `nativePlugin`.

3. Hand `lintTrees` to `defineLinter` as its `lint`. Its `name` begins the id of a syntax error, `<name>/syntax`.

   ```ts
   export const linter = defineLinter<ReturnType<typeof defineRule>, typeof OwnSchema.fields>({
     files: ["**/*"],
     scope: "file",
     settings: OwnSchema,
     lint: lintTrees({ name: "toml" }),
   });
   ```

One linter takes rules of any number of languages. A rule runs only on the files whose names end in an extension of its language, and a file that no rule reads is not parsed.

## Core Patterns

### Write a parser

A parser of any kind implements `Language`. `read` returns the source and a tree, or a `SyntaxError` with its offset in bytes. The frame reports the error in that file and goes on with the others.

```rust
use vpa_lintframe::tree::{Builder, Document, Language, Shape, Source, SyntaxError};

vpa_lintframe::kinds! {
    pub enum Kind, Tag {
        Document,
        Entry { key: String },
    }
}

pub struct Ini;

impl Language for Ini {
    const NAME: &'static str = "ini";
    const EXTENSIONS: &'static [&'static str] = &["ini"];
    type Document = Document<Kind>;

    fn kinds() -> Vec<Shape> {
        Kind::shapes()
    }

    fn read(raw: &str) -> Result<Self::Document, SyntaxError> {
        let source = Source::new(raw);
        let mut tree = Builder::new(Kind::Document, 0..source.text.len(), source.line_count());
        for (index, &start) in source.line_starts.iter().enumerate() {
            let line = source.line(index);
            let Some((key, value)) = line.split_once('=') else {
                let message = "Write an entry as key=value".to_owned();
                return Err(SyntaxError { at: start, message });
            };
            let kind = Kind::Entry { key: key.to_owned() };
            tree.leaf(kind, start..start + line.len(), Some(value.to_owned()));
        }
        let tree = tree.finish();
        Ok(Document { source, tree })
    }
}
```

- `Source::new` takes the byte order mark off and turns every line break into `\n`. Parse `source.text`, and give every range in bytes of it. The frame maps places and fixes back to the file as it is written.
- `Builder::open` and `close` nest nodes, and `leaf` adds one without children.
- A field of a kind is a `String`, a `bool`, a number, a `NodeId`, an `Option` of these or an enum from `choices!`.
- A parser that exists, such as one of oxc, fills the same `Builder` from its visitor. `Named` takes kinds that are known only at run time.
- Every node of a tree-sitter grammar has the flag `extra`, which is on for what the grammar takes anywhere, such as a comment.
- `tree_sitter!` takes `before: check` for a function that refuses a text before the grammar sees it. Use it where deep nesting overflows the stack of a grammar, since that ends Node.js.

### Type the nodes

`kinds` of `nativeLanguage` gives `node.data` its types. Without it, `node.data` holds nothing that the types know.

```ts
const INI_KINDS = { document: {}, entry: { key: "text", value: "text" } } as const;
```

The types are `"text"`, `"number"`, `"flag"`, `"node"`, a list of the names of an enum, and `{ optional: type }`. The check fails when the table differs from what the addon says. The types of a context and of a node come from `defineRule`.

```ts
type IniContext = Parameters<Parameters<typeof defineRule<typeof INI_KINDS>>[0]["createOnce"]>[0];

type IniNode = IniContext["sourceCode"]["ast"];
```

### Write a rule in TypeScript

The form is that of `createOnce` in Oxlint.

```ts
import { defineRule } from "@r_masseater/vpa-lintframe/tree";

export const noEmpty: ReturnType<typeof defineRule> = defineRule({
  meta: { description: "An entry has a value" },
  language: ini,
  createOnce: (context) => ({
    entry: (node) => {
      if (node.data.value === "") {
        context.report({
          node,
          message: "Write a value",
          fix: (fixer) => fixer.remove(node),
        });
      }
    },
  }),
});
```

- `language` takes one language or a list of languages with the same kinds.
- `createOnce` runs once for a group of files. Read `options` in it and the rest of the context only in the visitors, and reset what the rule collects in `before`.
- `before` returns `false` to skip a file. `after` runs at the end of a file. `"entry:exit"` runs after the children.
- `context.sourceCode` has `ast`, `getText` and `getAncestors`.
- A rule with `meta.readsOtherFiles: true` gets the trees of other files from `context.filesIn(globs)`. The frame remembers which files it looked at.

### Write a rule in Rust

`TreeRule` takes the language, and `plugin!` exports it beside other rules. `VISITS` names the kinds that `run` gets, and a file without any of them is passed over. `run_once` gets the whole tree.

```rust
use vpa_lintframe::NoOptions;
use vpa_lintframe::tree::{TreeContext, TreeRule};

pub struct HttpsOnly;

impl TreeRule for HttpsOnly {
    type Language = Toml;
    type Options = NoOptions;
    const NAME: &'static str = "https-only";
    const DESCRIPTION: &'static str = "Writes each address with https";
    const VISITS: &'static [&'static str] = &["string"];

    fn run(&self, id: u32, context: &mut TreeContext<'_, Self>) {
        let node = context.node(id);
        if let Some(at) = context.text_of(id).find("http://") {
            let scheme = node.start + at..node.start + at + "http".len();
            let fix = (scheme, "https".to_owned());
            context.report_with_fix(node.start..node.end, "Write https", fix);
        }
    }
}
```

The Rust rules of one plugin share the tree of a file. Write a rule in Rust when it looks at most nodes of many files, and in TypeScript otherwise.

### Read trees in a linter with its own rules

A linter whose rules have a form of their own takes the reader instead of `lintTrees`.

```ts
import { markdown, openLanguage } from "@r_masseater/vpa-lintframe/tree";

const { readTrees, readTexts, parseTrees, findText, placeFixes } = yield * openLanguage(markdown());
const files = yield * readTrees({ root, paths });
```

- `readTrees` and `readTexts` leave out a path that does not exist. `text` is the file as it is written, and `document()` opens its tree with `source` and `walk`.
- `parseTrees` takes `{ path, text }` of texts that are in no file.
- `findText` reads one other file at once, and gives none for a path that names no text file.
- `placeFixes(text, fixes)` takes the written text and fixes in bytes of the tree.

## Common Mistakes

- **Taking `context.filename` or `report` in `createOnce` itself.** No file is open there, and the check fails. Move it into a visitor.
- **Giving ranges of the raw text.** They are off in a file with a byte order mark or `\r\n`. Parse the text of `Source`.
- **A grammar that cannot read valid files.** Run it on the files of a real repository before writing rules. An error node in a tree-sitter tree becomes a syntax error of the whole file.
- **A comment that turns a rule off.** The frame has none. Change the rule so that it reports only what is wrong.

## Completion

- The files of a real repository are read without an unexpected `<name>/syntax`.
- A rule reports the right line and column in a file that starts with a byte order mark and has characters outside ASCII.

## 出典

- [the languages of the tests](github:masseater/vpa/libs/vpa-lintframe/test-languages/src)
