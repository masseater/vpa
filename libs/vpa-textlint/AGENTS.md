# @r_masseater/vpa-textlint

This workspace carries textlint as a vpa tool. It lints the Markdown files that Git lists, and the files of each entry of `sources`.

Read the settings only from the `textlint` key of `vite.config.ts`. Rule packages come in as modules in the settings, never from a config file.

A setting that cannot take effect fails the run, and a file that no rule could read is a finding. Never skip either in silence.
