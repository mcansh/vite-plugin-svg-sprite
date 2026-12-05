import { describe, it } from "node:test"

import { RuleTester } from "oxlint/plugins-dev"

import { noAfterCloseAfterFixtureRule } from "./no-after-close-after-fixture-plugin.ts"

RuleTester.describe = describe

RuleTester.it = it

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } })

tester.run("no-after-close-after-fixture", noAfterCloseAfterFixtureRule, {
  valid: [
    `test("uses fixture cleanup", async (t) => {
      let { config, cleanup } = await createFixture(t, {})
      let server = await createServer(config)
      cleanup(() => server.close())
    })`,
    `test("no fixture created", async (t) => {
      let server = await createServer({})
      t.after(() => server.close())
    })`,
    `test("close registered before fixture", async (t) => {
      let server = await createServer({})
      t.after(() => server.close())
      await createFixture(t, {})
    })`,
    `test("subtest shadows context parameter", async (t) => {
      await createFixture(t, {})
      await t.test("child", async (t) => {
        let server = await createServer({})
        t.after(() => server.close())
      })
    })`,
    `async function createFixture(t: TestContext) {
      let cleanups: Array<() => Promise<void>> = []
      t.after(async () => {
        await fsp.rm(root, { recursive: true, force: true })
      })
      return { cleanups }
    }`,
  ],
  invalid: [
    {
      code: `test("server close in t.after", async (t) => {
        let { config } = await createFixture(t, {})
        let server = await createServer(config)
        t.after(() => server.close())
      })`,
      errors: [{ messageId: "afterCloseAfterFixture", data: { context: "t" } }],
    },
    {
      code: `test("watcher close in t.after", async (t) => {
        let { config } = await createFixture(t, {})
        let watcher = await build(config)
        t.after(() => watcher.close())
      })`,
      errors: [{ messageId: "afterCloseAfterFixture", data: { context: "t" } }],
    },
    {
      code: `test("async block close in t.after", async (t) => {
        let { config } = await createFixture(t, {})
        let server = await createServer(config)
        t.after(async () => {
          await server.close()
        })
      })`,
      errors: [{ messageId: "afterCloseAfterFixture", data: { context: "t" } }],
    },
    {
      code: `test("nested subtest reuses outer t", async (t) => {
        let { config } = await createFixture(t, {})
        await t.test("sub", async () => {
          let server = await createServer(config)
          t.after(() => server.close())
        })
      })`,
      errors: [{ messageId: "afterCloseAfterFixture", data: { context: "t" } }],
    },
  ],
})
