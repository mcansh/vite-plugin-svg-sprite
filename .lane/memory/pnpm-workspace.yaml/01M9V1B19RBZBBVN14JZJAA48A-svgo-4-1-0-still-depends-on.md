---
id: 01M9V1B19RBZBBVN14JZJAA48A
anchor: '@file'
created: 2026-12-14T19:44:11Z
norm: '1'
supersedes: 01M9V0V9PMTZK8HS6ZEQT973VR
---

svgo 4.1.0 still depends on css-what ^7.0.0 and css-select ^6.0.0. Keep the svgo>css-what and css-select>css-what overrides at ^8.1.0 until an svgo release declares css-what >= 8.1.0. A later css-what major is untested against this svgo. pnpm accepts one parent per selector. Do not satisfy this by overriding css-select to 7. css-what 8 is ESM-only, and these packages load svgo through its import entry.
