# @r_masseater/vpa-fallow

This workspace carries fallow as a vpa tool. It runs the `fallow` command of the repository five times side by side against a temporary config file written from the `fallow` key of `vite.config.ts`, and turns its SARIF, its JSON report and its warnings into findings. When paths are given, `fallow project info` names the files that they may lead to.

fallow passes a run although it skipped files or a setting has no effect, and says so only in the JSON report (`workspace_diagnostics`, `threshold_overrides`) and in its log. Keep reading both.

A notice of a kind that `src/read-report/fallow-notices.ts` does not list is a finding under its own name. After an upgrade of fallow, sort each new kind there: a setting without effect, or a notice that says nothing about the analysis.

Do not write the fallow binary as a dependency here. The repository that runs the tool installs `fallow`.
