# @r_masseater/vpa-fallow

This workspace carries fallow as a vpa tool. It runs the `fallow` command of the repository four times side by side against a temporary config file written from the `fallow` key of `vite.config.ts`, and turns its SARIF, its JSON report and its warnings into findings.

fallow passes a run although it skipped files or ignored settings, and says so only in the JSON report (`workspace_diagnostics`) and in its log. Keep reading both.

Do not write the fallow binary as a dependency here. The repository that runs the tool installs `fallow`.
