import { describe, it } from "node:test"

import { RuleTester } from "oxlint/plugins-dev"

import { noObjectParametersRule } from "./anti-slop/rules/no-object-parameters.ts"
import { noReduceAccumulatorCopyRule } from "./anti-slop/rules/no-reduce-accumulator-copy.ts"

RuleTester.describe = describe

RuleTester.it = it

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } })

tester.run("no-object-parameters alias scope", noObjectParametersRule, {
  valid: [
    `type Raw = string
type Fallback = Raw
type BoxOrFallback<Raw> = { item: Raw } | Fallback
function read(value: BoxOrFallback<object>) {
  return value
}`,
    `type Payload = object
const Item = class Payload {
  read(payload: Payload) {
    return payload
  }
}`,
  ],
  invalid: [
    {
      code: `type Alias = object
function read(value: Alias) {
  return value
}`,
      errors: [{ messageId: "objectParameter" }],
    },
    {
      code: `type Id<T> = T
type Box<T> = Id<T>
function read(value: Box<object>) {
  return value
}`,
      errors: [{ messageId: "objectParameter" }],
    },
    {
      code: `type Fallback = object
type Box<T> = { item: T } | Fallback
function read(value: Box<string>) {
  return value
}`,
      errors: [{ messageId: "objectParameter" }],
    },
    {
      code: `type Payload = object
const Item = class Payload {}
function read(payload: Payload) {
  return Item.name
}`,
      errors: [{ messageId: "objectParameter" }],
    },
  ],
})

function reduce(body: string) {
  return `function summarize(values: number[]) {
  return values.reduce((totals, value) => {
    totals.push(value)
    ${body}
    return totals
  }, [])
}`
}

tester.run("no-reduce-accumulator-copy bounded slices", noReduceAccumulatorCopyRule, {
  valid: [
    reduce("const lastTwo = totals.slice(-2)"),
    reduce("const head = totals.slice(0, 2)"),
    reduce("const window = totals.slice(-5, -1)"),
    reduce("const upToEnd = totals.slice(-2, 5)"),
  ],
  invalid: [
    {
      code: reduce("const copy = totals.slice()"),
      errors: [{ messageId: "accumulatorCopy" }],
    },
    {
      code: reduce("const tail = totals.slice(1)"),
      errors: [{ messageId: "accumulatorCopy" }],
    },
    {
      code: reduce("const almost = totals.slice(0, -1)"),
      errors: [{ messageId: "accumulatorCopy" }],
    },
    {
      code: reduce("const copy = totals.concat([])"),
      errors: [{ messageId: "accumulatorCopy" }],
    },
  ],
})
