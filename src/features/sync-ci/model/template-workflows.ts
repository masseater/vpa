import { Array as Arr } from "effect";

import { SETUP_ACTION, templateAction, pinned } from "./template.ts";

/** @internal */
export interface TemplateWorkflow {
  readonly name: string;
  readonly source: string;
  readonly ownJobs: readonly string[];
}

const IF_PULL_REQUEST = "github.event_name == 'pull_request'";

const UP_TO_DATE_SOURCE = Arr.join(
  [
    "name: up-to-date",
    "",
    "on:",
    "  pull_request:",
    "    types: [opened, synchronize, reopened, ready_for_review, edited]",
    "  workflow_dispatch:",
    "",
    "permissions: {}",
    "",
    "env:",
    `  TAKUMI_GUARD_TOKEN: \${{ secrets.TAKUMI_GUARD_TOKEN }}`,
    "",
    "jobs:",
    "  up-to-date:",
    "    runs-on: ubuntu-latest",
    "    permissions:",
    "      contents: read",
    "    steps:",
    `      - if: ${IF_PULL_REQUEST}`,
    "        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1",
    "        with:",
    "          persist-credentials: false",
    `      - if: ${IF_PULL_REQUEST}`,
    `        uses: ${pinned(SETUP_ACTION)}`,
    `      - if: ${IF_PULL_REQUEST}`,
    "        env:",
    `          TITLE: \${{ github.event.pull_request.title }}`,
    `          NUMBER: \${{ github.event.pull_request.number }}`,
    '        run: vp exec msch --message "$TITLE (#$NUMBER)"',
    "",
    "  wake:",
    "    needs: [up-to-date]",
    `    if: always() && ${IF_PULL_REQUEST}`,
    "    runs-on: ubuntu-latest",
    "    permissions:",
    "      actions: write",
    "    steps:",
    "      - env:",
    `          GH_TOKEN: \${{ github.token }}`,
    `          DEFAULT_BRANCH: \${{ github.event.repository.default_branch }}`,
    '        run: gh workflow run update-branches.yml --repo "$GITHUB_REPOSITORY" --ref "$DEFAULT_BRANCH"',
    "",
  ],
  "\n",
);

const UPDATE_BRANCHES_SOURCE = Arr.join(
  [
    "name: update-branches",
    "",
    "on:",
    "  push:",
    "    branches: [main]",
    "  schedule:",
    '    - cron: "17 * * * *"',
    "  workflow_dispatch:",
    "",
    "permissions: {}",
    "",
    "concurrency:",
    `  group: \${{ github.workflow }}`,
    "  cancel-in-progress: false",
    "",
    "jobs:",
    "  update:",
    "    runs-on: ubuntu-latest",
    "    permissions:",
    "      contents: read",
    "      id-token: write",
    "    steps:",
    `      - uses: ${pinned(templateAction("update-branches"))}`,
    "",
    "  ci-telemetry:",
    "    needs: [update]",
    "    if: always()",
    "    runs-on: ubuntu-latest",
    "    permissions:",
    "      actions: read",
    "      contents: read",
    "    steps:",
    `      - uses: ${pinned(templateAction("ci-telemetry"))}`,
    "        with:",
    `          github-token: \${{ github.token }}`,
    "",
  ],
  "\n",
);

/** @internal */
export const TEMPLATE_WORKFLOWS: readonly TemplateWorkflow[] = [
  { name: "up-to-date.yml", source: UP_TO_DATE_SOURCE, ownJobs: ["up-to-date"] },
  { name: "update-branches.yml", source: UPDATE_BRANCHES_SOURCE, ownJobs: [] },
];
