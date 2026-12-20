# @r_masseater/vpa-dependencies

This workspace carries the CLI tools and the apt packages a repository needs as a vpa tool that only installs. The `dependencies` key of `vite.config.ts` lists the tools, `.github/linux-packages.txt` lists the apt packages, and `vpa install` installs both. It has no binary.

The shared `setup` action of masseater/ecosystems reads `.github/linux-packages.txt` before it installs dependencies, so keep that file where it is.
