/**
 * @hime5 vpa-dependencies.test.renovate-preset.tools
 * @internal
 */
export const TOOLS = {
  "acme/demo": {
    version: "1.2.3",
    bin: ["demo"],
    assets: {
      "linux-x64": "demo-{version}-linux.tar.gz",
      "darwin-arm64": "demo-{version}-mac.tar.gz",
    },
    sha256: {
      "linux-x64": "1111111111111111111111111111111111111111111111111111111111111111",
      "darwin-arm64": "2222222222222222222222222222222222222222222222222222222222222222",
    },
  },
  "acme/plain": { version: "0.1.0", bin: ["plain"] },
  "acme/short": {
    version: "2.0.0",
    sha256: { "linux-x64": "3333333333333333333333333333333333333333333333333333333333333333" },
  },
  "acme/tagged": {
    version: "4.0.0",
    base: "https://github.com/acme/tagged/releases/download/tagged-{version}",
    assets: { "linux-x64": "tagged.tar.gz" },
    sha256: { "linux-x64": "4444444444444444444444444444444444444444444444444444444444444444" },
  },
  dotnet: {
    version: "11.0.100",
    base: "https://builds.dotnet.microsoft.com/dotnet/Sdk/{version}",
    assets: { "linux-x64": "dotnet-sdk-{version}-linux-x64.tar.gz" },
  },
};
