# @r_masseater/vpa-lintframe

The frame of a linter that is a vpa tool. It reads the `extends`, `plugins`, `rules`, `overrides` and `ignores` of the linter's key, picks the files to check, remembers findings per file, and loads rules written in Rust, so that a linter writes only how it reads a file and the shape of its rules.

```sh
vp add @r_masseater/vpa-lintframe
```

## Skills

- [write-linter](skills/write-linter/SKILL.md)
