---
id: 01M98FJEE9NRFW8E26Y9JNQ6ZQ
anchor: function createClientBuildRecordSchema
created: 2026-12-07T14:47:20Z
norm: '1'
---

Build the valibot schema lazily rather than at module top level so external calls do not survive tree-shaking when only pure exports like DEFAULT_COPY_ATTRS are imported.
