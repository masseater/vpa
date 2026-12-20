# @r_masseater/vpa-fallow

This workspace carries fallow as a vpa tool. It runs the `fallow` command four times against a temporary config file written from the `fallow` key of `vite.config.ts`, and turns the SARIF it prints into findings.

Do not write the fallow binary as a dependency here. The repository that runs the tool installs `fallow`.
