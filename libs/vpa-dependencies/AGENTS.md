# @r_masseater/vpa-dependencies

This workspace carries the CLI tools and the apt packages a repository needs as a vpa tool that only installs. The `dependencies` key of `vite.config.ts` lists the tools, the file `linux-packages.txt` in the `.github` folder of that repository lists the apt packages, and `vpa install` installs both. It has no binary.

The shared `setup` action of masseater/ecosystems reads the same file before it installs dependencies, so do not change where the file is looked for. This repository needs no apt package and has no such file.
