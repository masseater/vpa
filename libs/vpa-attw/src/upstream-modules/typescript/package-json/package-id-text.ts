import type { PackageId } from "#/upstream-modules/typescript/resolution/index.ts";

/** @hime5 vpa-attw.package-id-text.no-characters */
const NO_CHARACTERS = 0;

const qualifiedName = (packageId: PackageId): string => {
  if (packageId.subModuleName.length > NO_CHARACTERS) {
    return `${packageId.name}/${packageId.subModuleName}`;
  }
  return packageId.name;
};

export const packageIdToString = (packageId: PackageId): string =>
  `${qualifiedName(packageId)}@${packageId.version}${packageId.peerDependencies}`;
