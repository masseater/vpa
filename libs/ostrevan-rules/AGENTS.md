# @r_masseater/ostrevan-rules

This workspace holds the official rules of ostrevan. A rule decodes its own options and returns findings without a rule id; ostrevan adds the id.

`banned` reads the options of `allowed`, and `same-specifier` reads those of `exact-dependencies`, through `optionsOf`, so a rule that depends on another one looks it up by its name in the same plugin.
