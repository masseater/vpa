import { Option } from "effect";
import type { SourceFile } from "tsrs/ast";

import { toPath } from "#/upstream-modules/typescript/paths/index.ts";
import type { ResolutionMode } from "#/upstream-modules/typescript/resolution/index.ts";
import { attachFileInfo } from "#/upstream-modules/typescript/source-file.ts";
import { parseSourceFile } from "#/upstream-modules/typescript/ts-api.ts";

/** @hime5 vpa-attw.host-sources.source-file-origin */
export interface SourceFileOrigin {
  readonly read: (fileName: string) => Option.Option<string>;
  readonly impliedFormat: (fileName: string) => Option.Option<ResolutionMode>;
}

/** @hime5 vpa-attw.host-sources.source-file-store */
export interface SourceFileStore {
  readonly open: (fileName: string) => Option.Option<SourceFile>;
  readonly cached: (fileName: string) => Option.Option<SourceFile>;
}

export const createSourceFileStore = (origin: SourceFileOrigin): SourceFileStore => {
  const sourceFiles = new Map<string, SourceFile>();
  const cached = (fileName: string): Option.Option<SourceFile> =>
    Option.fromNullishOr(sourceFiles.get(toPath(fileName)));
  const storeParsed = (fileName: string, content: string): SourceFile => {
    const parsed = parseSourceFile(fileName, content, Option.none());
    const sourceFile = attachFileInfo(parsed, origin.impliedFormat(fileName));
    sourceFiles.set(toPath(fileName), sourceFile);
    return sourceFile;
  };
  return {
    open: (fileName) =>
      Option.orElse(cached(fileName), () =>
        origin.read(fileName).pipe(Option.map((content) => storeParsed(fileName, content))),
      ),
    cached,
  };
};
