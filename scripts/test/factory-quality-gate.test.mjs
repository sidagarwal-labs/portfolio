import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { describe, test } from "node:test";
import { checkedResult, inspectFactoryPatch, verifyRegressionResults } from "../factory-quality-gate.mjs";

const REGRESSION = "tests/e2e/nested/new behavior.spec.ts";
const SECOND_REGRESSION = "tests/e2e/edge.spec.ts";
const EXISTING_TEST = "tests/e2e/existing.spec.ts";
const ROOT_DIR = "C:\\factory workspace\\tests\\e2e";
const ASSERTION_MESSAGE = "expect(received).toBe(expected)\nExpected: \"visible\"\nReceived: \"hidden\"";
const REGRESSION_SOURCE = [
  "import { expect, test } from \"@playwright/test\";",
  "test(\"main content is visible\", async ({ page }) => {",
  "  await page.goto(\"/\");",
  "  await expect(page.getByRole(\"main\")).toBeVisible();",
  "});",
  ""
].join("\n");

function git(repository, args, input) {
  const result = spawnSync("git", args, {
    cwd: repository,
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: join(repository, ".unused-global-gitconfig"),
      GIT_CONFIG_NOSYSTEM: "1"
    },
    input,
    maxBuffer: 1024 * 1024,
    windowsHide: true
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr.toString("utf8")}`);
  return result.stdout;
}

function fixturePath(repository, file) {
  return join(repository, ...file.split("/"));
}

function writeFixture(repository, file, content) {
  const parts = file.split("/");
  mkdirSync(join(repository, ...parts.slice(0, -1)), { recursive: true });
  writeFileSync(fixturePath(repository, file), content);
}

function commit(repository, message, stage = true) {
  if (stage) git(repository, ["add", "--all"]);
  git(repository, [
    "commit", "--quiet", "-m", message,
    "-m", "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
  ]);
  return git(repository, ["rev-parse", "HEAD"]).toString("utf8").trim();
}

function createRepository(t) {
  const repository = mkdtempSync(join(process.cwd(), ".factory quality gate-"));
  t.after(() => rmSync(repository, { recursive: true, force: true }));
  git(repository, ["init", "--quiet", "--initial-branch=main", "--template="]);
  for (const [key, value] of [
    ["user.name", "Factory Test"],
    ["user.email", "factory-test@example.invalid"],
    ["core.autocrlf", "false"],
    ["core.eol", "lf"],
    ["commit.gpgsign", "false"]
  ]) {
    git(repository, ["config", "--local", key, value]);
  }
  for (const [file, content] of Object.entries({
    "src/app.ts": "export const title = \"Portfolio\";\n",
    "src/remove.ts": "export const obsolete = true;\n",
    "src/old name.ts": "export const renamed = \"unchanged content\";\n",
    "src/content/generated/feed.json": "{\"entries\":[]}\n",
    [EXISTING_TEST]: REGRESSION_SOURCE,
    "tests/e2e/support.ts": "export const selector = \"main\";\n",
    "package.json": "{\"private\":true}\n"
  })) {
    writeFixture(repository, file, content);
  }
  return { repository, base: commit(repository, "Create fixture baseline") };
}

function patch(repository, base, head = "HEAD") {
  return git(repository, ["diff", "--binary", "--full-index", "--no-renames", base, head, "--"]);
}

function assertInspection(inspection, changedFiles, regressionFiles, patchBytes) {
  assert.ok(Array.isArray(inspection.changedFiles));
  assert.ok(Array.isArray(inspection.regressionFiles));
  assert.deepEqual([...inspection.changedFiles].sort(), [...changedFiles].sort());
  assert.deepEqual([...inspection.regressionFiles].sort(), [...regressionFiles].sort());
  assert.equal(inspection.patchBytes, patchBytes);
}

function passedTest(overrides = {}) {
  return {
    expectedStatus: "passed",
    status: "expected",
    results: [{ status: "passed", retry: 0 }],
    ...overrides
  };
}

function failedTest(errorFields = { error: { message: ASSERTION_MESSAGE } }) {
  return passedTest({
    status: "unexpected",
    results: [{ status: "failed", retry: 0, ...errorFields }]
  });
}

function spec(file, ...tests) {
  return { title: file, file, tests };
}

function reportFor(specs, rootDir = ROOT_DIR) {
  return {
    config: { rootDir },
    suites: [{
      title: "outer suite",
      specs: [],
      suites: [{
        title: "nested describe",
        specs: [],
        suites: [{ title: "inner describe", specs, suites: [] }]
      }]
    }],
    errors: [],
    stats: { expected: 999, unexpected: 999, skipped: 999, flaky: 999 }
  };
}

test("the focused runner refuses a green pipeline exit hiding red JSON and reports a real failing process", () => {
  const report = reportFor([spec(REGRESSION, failedTest(), passedTest())]);
  assert.throws(() => checkedResult(0, report, [REGRESSION], "baseline"), /did not pass/);
  assert.throws(() => checkedResult(null, report, [REGRESSION], "baseline"), /exit/);
  const failed = checkedResult(1, report, [REGRESSION], "baseline");
  assert.equal(failed.status, 1);
  assert.equal(failed.totalTests, 2);
  assert.equal(failed.failures[0].assertion, ASSERTION_MESSAGE);
  assert.throws(() => checkedResult(1, reportFor([spec(REGRESSION, passedTest())]), [REGRESSION], "candidate"), /did not fail/);
});

test("return only concrete assertion failures, never retries, timeouts, setup errors or an incomplete report", () => {
  const feedback = (report) => verifyRegressionResults(report, [REGRESSION], { phase: "feedback" });
  const report = (failure) => reportFor([spec(REGRESSION, passedTest()), spec(EXISTING_TEST, failure)]);
  assert.deepEqual(feedback(report(failedTest())), [{ file: EXISTING_TEST, title: EXISTING_TEST, assertion: ASSERTION_MESSAGE }]);
  for (const invalid of [
    report(passedTest()), reportFor([spec(EXISTING_TEST, failedTest())]),
    { ...report(failedTest()), errors: [{ message: "web server failed" }] },
    report(failedTest({ error: { message: "Navigation timeout" } })),
    report(failedTest({ errors: [{ message: ASSERTION_MESSAGE }, { message: "Browser crashed" }] })),
    report(passedTest({ status: "unexpected", results: [{ status: "timedOut", error: { message: ASSERTION_MESSAGE } }] })),
    report(passedTest({ results: [{ status: "passed", retry: 1 }] }))
  ]) assert.throws(() => feedback(invalid));
  assert.throws(() => verifyRegressionResults(report(failedTest()), [REGRESSION]), /did not pass/);
});

describe("inspectFactoryPatch", () => {
  test("allows 24 Portfolio changes, counts renames as delete/add, and honors head", (t) => {
    const { repository, base } = createRepository(t);
    writeFixture(repository, "src/app.ts", "export const title = \"Accessible portfolio\";\n");
    rmSync(fixturePath(repository, "src/remove.ts"));
    renameSync(
      fixturePath(repository, "src/old name.ts"),
      fixturePath(repository, "src/renamed source.ts")
    );
    writeFixture(repository, "src/new card.ts", "export const card = \"new\";\n");
    writeFixture(repository, REGRESSION, REGRESSION_SOURCE);
    const head = commit(repository, "Change source and add regression");
    const changedFiles = [
      "src/app.ts", "src/remove.ts", "src/old name.ts",
      "src/renamed source.ts", "src/new card.ts", REGRESSION
    ];
    const patchBytes = patch(repository, base, head).length;
    assertInspection(
      inspectFactoryPatch({ repository, base }),
      changedFiles, [REGRESSION], patchBytes
    );

    for (let n = 7; n <= 24; n++) writeFixture(repository, `src/part-${n}.ts`, `export const part = ${n};\n`);
    commit(repository, "Reach the Portfolio file limit");
    assert.equal(inspectFactoryPatch({ repository, base }).changedFiles.length, 24);
    writeFixture(repository, "src/extra.ts", "export const extra = true;\n");
    commit(repository, "Exceed the Portfolio file limit");
    assert.throws(() => inspectFactoryPatch({ repository, base }), /25 files/);
    assertInspection(
      inspectFactoryPatch({ repository, base, head }),
      changedFiles, [REGRESSION], patchBytes
    );
  });

  test("allows new e2e support files but lists only newly added specs as regressions", (t) => {
    const { repository, base } = createRepository(t);
    const helper = "tests/e2e/nested/new helper.ts";
    writeFixture(repository, helper, "export const label = \"Main content\";\n");
    writeFixture(repository, REGRESSION, REGRESSION_SOURCE);
    writeFixture(repository, SECOND_REGRESSION, REGRESSION_SOURCE);
    commit(repository, "Add two regressions and their helper");
    assertInspection(
      inspectFactoryPatch({ repository, base }),
      [helper, REGRESSION, SECOND_REGRESSION],
      [REGRESSION, SECOND_REGRESSION],
      patch(repository, base).length
    );
  });

  test("rejects edits, deletions, and renames of any existing e2e files", async (t) => {
    const cases = [
      ["edit a spec", (repository) => writeFixture(repository, EXISTING_TEST, `${REGRESSION_SOURCE}\n`)],
      ["delete a spec", (repository) => rmSync(fixturePath(repository, EXISTING_TEST))],
      ["edit a helper", (repository) => writeFixture(repository, "tests/e2e/support.ts", "export const selector = \"body\";\n")],
      ["delete a helper", (repository) => rmSync(fixturePath(repository, "tests/e2e/support.ts"))],
      ["rename a spec to a new spec", (repository) => renameSync(
        fixturePath(repository, EXISTING_TEST),
        fixturePath(repository, SECOND_REGRESSION)
      )],
      ["move a helper into source", (repository) => renameSync(
        fixturePath(repository, "tests/e2e/support.ts"),
        fixturePath(repository, "src/moved-helper.ts")
      )]
    ];
    for (const [name, mutate] of cases) {
      await t.test(name, (t) => {
        const { repository, base } = createRepository(t);
        writeFixture(repository, REGRESSION, REGRESSION_SOURCE);
        mutate(repository);
        commit(repository, name);
        assert.throws(() => inspectFactoryPatch({ repository, base }), Error);
      });
    }
  });

  test("rejects dependencies, workflows, lookalike directories, and all generated-content changes", async (t) => {
    const cases = [
      ["package.json", "{\"private\":true,\"dependencies\":{\"example\":\"1.0.0\"}}\n"],
      [".github/workflows/build.yml", "name: changed\n"],
      ["src-lookalike/escape.ts", "export const escape = true;\n"],
      ["tests/e2e-lookalike/escape.spec.ts", REGRESSION_SOURCE],
      ["src/content/generated/feed.json", "{\"entries\":[\"changed\"]}\n"],
      ["src/content/generated/new.json", "{}\n"],
      ["src/content/generated/feed.json", null]
    ];
    for (const [file, content] of cases) {
      await t.test(`${content === null ? "delete" : "write"} ${file}`, (t) => {
        const { repository, base } = createRepository(t);
        writeFixture(repository, REGRESSION, REGRESSION_SOURCE);
        if (content === null) rmSync(fixturePath(repository, file));
        else writeFixture(repository, file, content);
        commit(repository, "Attempt a forbidden path change");
        assert.throws(() => inspectFactoryPatch({ repository, base }), Error);
      });
    }
  });

  test("requires a new .spec.ts regression, not an unchanged spec or a similarly named helper", async (t) => {
    for (const kind of ["empty patch", "source only", "new non-spec tests"]) {
      await t.test(kind, (t) => {
        const { repository, base } = createRepository(t);
        if (kind !== "empty patch") {
          writeFixture(repository, "src/app.ts", "export const title = \"Changed\";\n");
          if (kind === "new non-spec tests") {
            writeFixture(repository, "tests/e2e/new-helper.ts", "export const helper = true;\n");
            writeFixture(repository, "tests/e2e/not-a-regression.spec.ts.txt", REGRESSION_SOURCE);
          }
          commit(repository, "Change files without adding a regression");
        }
        assert.throws(() => inspectFactoryPatch({ repository, base }), Error);
      });
    }
  });

  test("rejects symlinks, gitlinks, and binary data even in allowed directories", async (t) => {
    for (const kind of ["symlink", "submodule", "binary"]) {
      await t.test(kind, (t) => {
        const { repository, base } = createRepository(t);
        writeFixture(repository, REGRESSION, REGRESSION_SOURCE);
        if (kind === "binary") {
          writeFixture(repository, "src/binary.ts", Buffer.from([0, 1, 2, 3, 0, 255]));
          commit(repository, "Add binary data");
        } else {
          git(repository, ["add", "--all"]);
          const mode = kind === "symlink" ? "120000" : "160000";
          const object = kind === "symlink"
            ? git(repository, ["hash-object", "-w", "--stdin"], "app.ts").toString("utf8").trim()
            : base;
          // Index entries exercise real Git tree modes without Windows symlink privileges.
          git(repository, ["update-index", "--add", "--cacheinfo", mode, object, "src/special"]);
          commit(repository, `Add ${kind}`, false);
        }
        const diff = patch(repository, base);
        assert.ok(diff.length < 65536, "the forbidden object is below the byte budget");
        assert.match(diff.toString("utf8"), kind === "binary"
          ? /GIT binary patch/
          : new RegExp(`new file mode ${kind === "symlink" ? "120000" : "160000"}`));
        assert.throws(() => inspectFactoryPatch({ repository, base }), Error);
      });
    }
  });

  test("allows exactly 256 KiB and rejects one extra byte, counting UTF-8 bytes rather than characters", (t) => {
    const { repository, base } = createRepository(t);
    const file = "src/payload.ts";
    const prefix = "export const payload = \"";
    const suffix = "\";\n";
    writeFixture(repository, REGRESSION, REGRESSION_SOURCE);
    writeFixture(repository, file, `${prefix}${suffix}`);
    git(repository, ["add", "--all"]);
    const seedBytes = git(repository, [
      "diff", "--cached", "--binary", "--full-index", "--no-renames", base, "--"
    ]).length;
    const limit = 256 * 1024;
    const paddingBytes = limit - seedBytes;
    assert.ok(paddingBytes > 0);
    const padding = "é".repeat(Math.floor(paddingBytes / 2)) + "x".repeat(paddingBytes % 2);
    writeFixture(repository, file, `${prefix}${padding}${suffix}`);
    commit(repository, "Reach the exact patch-byte budget");
    assert.equal(patch(repository, base).length, limit, "fixture is at the inclusive boundary");
    assertInspection(
      inspectFactoryPatch({ repository, base }),
      [file, REGRESSION], [REGRESSION], limit
    );

    writeFixture(repository, file, `${prefix}${padding}x${suffix}`);
    commit(repository, "Exceed the patch-byte budget by one");
    const oversized = patch(repository, base);
    assert.equal(oversized.length, limit + 1);
    assert.ok(oversized.toString("utf8").length < limit, "character counting would miss the overflow");
    assert.throws(() => inspectFactoryPatch({ repository, base }), Error);
  });
});

describe("verifyRegressionResults", () => {
  test("walks nested suites and normalizes unambiguous report paths while counting actual tests", () => {
    const paths = [
      [ROOT_DIR, REGRESSION, SECOND_REGRESSION],
      [ROOT_DIR, "nested/new behavior.spec.ts", "edge.spec.ts"],
      [ROOT_DIR, "tests\\e2e\\nested\\new behavior.spec.ts", "tests\\e2e\\edge.spec.ts"],
      [ROOT_DIR, "nested\\new behavior.spec.ts", "edge.spec.ts"],
      [ROOT_DIR, `${ROOT_DIR}\\nested\\new behavior.spec.ts`, `${ROOT_DIR}\\edge.spec.ts`],
      ["/factory workspace/tests/e2e", "/factory workspace/tests/e2e/nested/new behavior.spec.ts", "/factory workspace/tests/e2e/edge.spec.ts"]
    ];
    for (const [rootDir, first, second] of paths) {
      const report = reportFor([
        spec(first, passedTest({ projectName: "chromium" }), passedTest({ projectName: "firefox" })),
        spec(second, passedTest())
      ], rootDir);
      report.suites[0].specs.push(spec(EXISTING_TEST, passedTest()));
      assert.deepEqual(
        verifyRegressionResults(report, [REGRESSION, SECOND_REGRESSION]),
        { totalTests: 4, regressionTests: 3, failingAssertions: 0 },
        first
      );
    }
  });

  test("accepts assertion-red baseline then truly green candidate, with passed edge cases in both", () => {
    const red = reportFor([
      spec(REGRESSION, failedTest(), passedTest()),
      spec(SECOND_REGRESSION, failedTest({
        errors: [{ message: "AssertionError: the navigation should be visible", stack: "at navigation.spec.ts:12:3" }]
      })),
      spec(EXISTING_TEST, passedTest())
    ]);
    const regressionFiles = [REGRESSION, SECOND_REGRESSION];
    assert.deepEqual(
      verifyRegressionResults(red, regressionFiles, { phase: "baseline" }),
      { totalTests: 4, regressionTests: 3, failingAssertions: 2 }
    );
    assert.throws(() => verifyRegressionResults(red, regressionFiles), Error);

    const green = reportFor([
      spec(REGRESSION, passedTest(), passedTest()),
      spec(SECOND_REGRESSION, passedTest()),
      spec(EXISTING_TEST, passedTest())
    ]);
    assert.deepEqual(
      verifyRegressionResults(green, regressionFiles, { phase: "candidate" }),
      { totalTests: 4, regressionTests: 3, failingAssertions: 0 }
    );
    green.stats.unexpected = 1;
    assert.throws(() => verifyRegressionResults(green, regressionFiles, { phase: "baseline" }), Error);
  });

  test("recognizes ERR_ASSERTION messages from result errors arrays", () => {
    const report = reportFor([
      spec(REGRESSION, failedTest({ errors: [{ message: "ERR_ASSERTION: expected the menu to be open" }] }))
    ]);
    assert.deepEqual(
      verifyRegressionResults(report, [REGRESSION], { phase: "baseline" }),
      { totalTests: 1, regressionTests: 1, failingAssertions: 1 }
    );
  });

  test("recognizes colored Playwright poll assertions without turning a red candidate green", () => {
    const message = "Error: focus after Tab from Projects\n\n" +
      "\x1b[2mexpect(\x1b[22m\x1b[31mreceived\x1b[39m\x1b[2m).\x1b[22mtoMatchObject\x1b[2m(\x1b[22mexpected\x1b[2m)\x1b[22m";
    const error = { message };
    const report = reportFor([spec(REGRESSION, failedTest({ error, errors: [{ message: `${message}\n\n- Expected true` }] }), passedTest())]);
    const verify = (phase) => verifyRegressionResults(report, [REGRESSION], { phase });
    assert.deepEqual(verify("baseline"), { totalTests: 2, regressionTests: 2, failingAssertions: 1 });
    assert.equal(verify("feedback")[0].assertion, "Error: focus after Tab from Projects\n\nexpect(received).toMatchObject(expected)\n\n- Expected true");
    assert.throws(() => verify("candidate"), /did not pass/);
    assert.equal(error.message, message);
  });

  test("color never makes a timeout, partial matcher name or mixed infrastructure failure valid evidence", () => {
    const timeout = { message: "\x1b[31mpage.goto: Timeout 30000ms exceeded\x1b[39m", stack: "at expect(page)" };
    for (const errors of [
      [timeout], [{ message: "unexpected re\x1b[2mexpect(value)\x1b[22m" }],
      [{ message: "\x1b[2mexpect(received).toBe(true)\x1b[22m" }, timeout]
    ]) {
      const report = reportFor([spec(REGRESSION, failedTest({ errors }))]);
      for (const phase of ["baseline", "feedback"]) {
        assert.throws(() => verifyRegressionResults(report, [REGRESSION], { phase }), /assertion|infrastructure/);
      }
    }
  });

  test("rejects invalid execution records anywhere, even alongside a genuine regression assertion", () => {
    const cases = [
      ["skip/fixme", passedTest({
        expectedStatus: "skipped", status: "skipped", annotations: [{ type: "fixme" }],
        results: [{ status: "skipped", retry: 0 }]
      })],
      ["expected failure", passedTest({
        expectedStatus: "failed", status: "expected",
        results: [{ status: "failed", retry: 0, error: { message: ASSERTION_MESSAGE } }]
      })],
      ["unexpected pass of an expected failure", passedTest({
        expectedStatus: "failed", status: "unexpected"
      })],
      ["flaky label", passedTest({ status: "flaky" })],
      ["failed then passed retry", passedTest({
        status: "flaky",
        results: [
          { status: "failed", retry: 0, error: { message: ASSERTION_MESSAGE } },
          { status: "passed", retry: 1 }
        ]
      })],
      ["multiple results disguised as expected", passedTest({
        results: [{ status: "passed", retry: 0 }, { status: "passed", retry: 1 }]
      })],
      ["single retained retry", passedTest({ results: [{ status: "passed", retry: 1 }] })],
      ["no results", passedTest({ results: [] })],
      ["actual skip disguised as expected", passedTest({ results: [{ status: "skipped", retry: 0 }] })],
      ["timeout during an assertion", passedTest({
        status: "unexpected",
        results: [{ status: "timedOut", retry: 0, error: { message: ASSERTION_MESSAGE } }]
      })],
      ["interrupted assertion", passedTest({
        status: "unexpected",
        results: [{ status: "interrupted", retry: 0, error: { message: ASSERTION_MESSAGE } }]
      })]
    ];
    for (const phase of ["candidate", "baseline"]) {
      for (const [name, invalid] of cases) {
        const report = reportFor([
          spec(REGRESSION, phase === "baseline" ? failedTest() : passedTest()),
          spec(EXISTING_TEST, invalid)
        ]);
        assert.throws(
          () => verifyRegressionResults(report, [REGRESSION], { phase }),
          Error, `${phase}: ${name}`
        );
      }
    }
  });

  test("does not mistake an expected status label for an actual passing result", () => {
    const report = reportFor([
      spec(REGRESSION, passedTest({
        results: [{ status: "failed", retry: 0, error: { message: ASSERTION_MESSAGE } }]
      }))
    ]);
    assert.throws(() => verifyRegressionResults(report, [REGRESSION]), Error);
  });

  test("rejects top-level errors and empty reports regardless of claimed statistics", () => {
    for (const phase of ["candidate", "baseline"]) {
      const report = reportFor([
        spec(REGRESSION, phase === "baseline" ? failedTest() : passedTest())
      ]);
      report.errors = [{ message: "Cannot find module imported by the Playwright configuration" }];
      assert.throws(() => verifyRegressionResults(report, [REGRESSION], { phase }), Error);
      const empty = reportFor([]);
      empty.stats.unexpected = 1;
      assert.throws(() => verifyRegressionResults(empty, [REGRESSION], { phase }), Error);
    }
  });

  test("requires every regression file to execute, not just one file or an empty spec", () => {
    for (const phase of ["candidate", "baseline"]) {
      const report = reportFor([
        spec(REGRESSION, phase === "baseline" ? failedTest() : passedTest())
      ]);
      const regressionFiles = [REGRESSION, SECOND_REGRESSION];
      assert.throws(() => verifyRegressionResults(report, regressionFiles, { phase }), Error);
      report.suites[0].suites[0].suites[0].specs.push(spec(SECOND_REGRESSION));
      assert.throws(() => verifyRegressionResults(report, regressionFiles, { phase }), Error);
    }
  });

  test("does not match regression files by basename, ambiguous suffix, or paths outside rootDir", () => {
    const impostors = [
      "elsewhere/new behavior.spec.ts",
      `unrelated/${REGRESSION}`,
      "C:\\outside\\tests\\e2e\\nested\\new behavior.spec.ts",
      "C:\\factory workspace\\tests\\e2e-copy\\nested\\new behavior.spec.ts",
      "..\\e2e-copy\\nested\\new behavior.spec.ts"
    ];
    for (const phase of ["candidate", "baseline"]) {
      for (const file of impostors) {
        const report = reportFor([
          spec(file, phase === "baseline" ? failedTest() : passedTest())
        ]);
        assert.throws(
          () => verifyRegressionResults(report, [REGRESSION], { phase }),
          Error, `${phase}: ${file}`
        );
      }
    }
  });

  test("does not use an unrelated file's assertion failure as regression red-before evidence", () => {
    const report = reportFor([
      spec(REGRESSION, passedTest()),
      spec(EXISTING_TEST, failedTest())
    ]);
    assert.throws(
      () => verifyRegressionResults(report, [REGRESSION], { phase: "baseline" }),
      Error
    );
  });

  test("rejects infrastructure failures and failures without assertion messages as baseline evidence", () => {
    const failures = [
      failedTest({ error: { message: "page.goto: Timeout 30000ms exceeded" } }),
      failedTest({ errors: [{ message: "page.goto: net::ERR_CONNECTION_REFUSED" }] }),
      failedTest({ error: { message: "Cannot find module './missing-component' imported from regression.spec.ts" } }),
      failedTest({ error: { message: "Transform failed: Unexpected token in component.ts" } }),
      failedTest({ error: { message: "page.goto: net::ERR_NAME_NOT_RESOLVED", stack: "at expect(page).toHaveTitle (helper.ts:4:2)" } }),
      failedTest({})
    ];
    for (const failure of failures) {
      const report = reportFor([spec(REGRESSION, failure)]);
      assert.throws(
        () => verifyRegressionResults(report, [REGRESSION], { phase: "baseline" }),
        Error
      );
    }
  });
});
