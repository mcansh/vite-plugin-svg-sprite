---
name: Vite SVG Sprite docs
description: A warm technical handbook for installing, configuring, and verifying the Vite plugin.
colors:
  rust: "#883d23"
  light-rust: "#f4b690"
  paper: "#f8f3e8"
  masthead: "#eee5d2"
  ink: "#302818"
  muted-ink: "#62553e"
  rule: "#cec0a6"
  code-paper: "#efe6d3"
  selection: "#e9c6a6"
  dark-paper: "#221e17"
  dark-masthead: "#2c251b"
  light-ink: "#f6ebd6"
  light-muted-ink: "#c6b79f"
  dark-rule: "#5e503b"
  dark-code-paper: "#332b20"
  dark-selection: "#67442d"
typography:
  display:
    fontFamily: "Georgia, Times New Roman, serif"
    fontSize: "clamp(2.25rem, 6vw, 4rem)"
    fontWeight: 500
    lineHeight: 1.08
    letterSpacing: "-0.035em"
  headline:
    fontFamily: "Georgia, Times New Roman, serif"
    fontSize: "clamp(2rem, 5vw, 3.3rem)"
    fontWeight: 500
    lineHeight: 1.08
    letterSpacing: "-0.035em"
  title:
    fontFamily: "Georgia, Times New Roman, serif"
    fontSize: "1.55rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.02em"
  body:
    fontFamily: "system-ui, sans-serif"
    fontSize: "1rem"
    lineHeight: 1.65
  label:
    fontFamily: "system-ui, sans-serif"
    fontSize: "0.875rem"
    lineHeight: 1.65
  code:
    fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace"
    fontSize: "0.87em"
rounded:
  code-block: "0.25rem"
  inline-code: "0.16em"
spacing:
  gutter: "clamp(1.25rem, 5vw, 3.5rem)"
components:
  chapter-navigation:
    backgroundColor: "{colors.masthead}"
    textColor: "{colors.muted-ink}"
    typography: "{typography.label}"
  section-outline:
    textColor: "{colors.muted-ink}"
    typography: "{typography.label}"
  outline-disclosure:
    textColor: "{colors.ink}"
    typography: "{typography.label}"
  code-block:
    backgroundColor: "{colors.code-paper}"
    textColor: "{colors.ink}"
    typography: "{typography.code}"
    rounded: "{rounded.code-block}"
    padding: "0.95rem 1.1rem"
  inline-code:
    backgroundColor: "{colors.code-paper}"
    typography: "{typography.code}"
    rounded: "{rounded.inline-code}"
    padding: "0.1em 0.23em"
  reference-table:
    textColor: "{colors.ink}"
---

# Design System: Vite SVG Sprite docs

## Overview

**Creative North Star: "Handbook"**

The docs read like a technical handbook. A chapter masthead sets the context, a wide article holds the instructions, and a small contents margin keeps section links within reach.

Warm paper and serif headings give the guide its character. Examples sit on inset paper so commands and code are easy to find while reading.

**Key Characteristics**

- Warm light and dark palettes with one link accent.
- Serif article headings, system body text, and monospace code.
- Chapter navigation above the article and section links beside it or in a disclosure.

## Colors

### Primary

- Rust and light rust mark inline links, keyboard focus, and the active chapter rule. Light rust carries those roles in dark mode.

### Neutral

- Paper is the article and page background. The masthead uses a darker paper tone.
- Ink carries prose, headings, and the active chapter. Muted ink carries the article introduction and secondary navigation.
- The rule color separates chapters, sections, and table rows. Code paper fills code examples, inline code, and table headings.
- The selection color marks selected text. The dark palette preserves the same roles and follows `prefers-color-scheme`.

## Typography

Georgia heads the article and the masthead wordmark. Body copy and navigation use the system sans-serif stack. Commands and code use the system monospace stack with ligatures disabled.

- The quickstart title uses the display size and balances across lines within `16ch`. Reference pages use the smaller headline size.
- Section headings pair the serif title style with a thin rule. Subheadings use the body face at `1.05rem`.
- Body copy starts at `1rem` with a `1.65` line height. The introduction uses `1.09rem` and a `58ch` maximum width.

## Layout

The masthead and article layout share a `72rem` maximum width and fluid horizontal gutters. The reading grid pairs an article up to `43rem` wide with a margin at least `10rem` wide. The margin sticks `1.5rem` from the top.

At `56rem` and below, the article centers in a single column. The contents move to a disclosure above the article. The Markdown and agent index links wrap below the article.

At `41rem` and below, the wordmark and GitHub link share the masthead's first row. Chapter links wrap across the second row. The article has less top and bottom padding, and table cells use narrower horizontal padding.

## Elevation & Depth

Paper tones and `1px` rules define the hierarchy. The masthead and code examples each use a distinct background tone.

## Shapes

The masthead, contents, and reference tables use square edges. Code blocks use lightly rounded corners. Inline code has a smaller radius that scales with the text.

## Components

### Navigation

Chapter links use muted ink at rest. Hover underlines the link in ink. The current chapter uses bold ink and a `2px` rust bottom rule. Keyboard focus uses a `2px` accent outline with a `4px` offset.

The wide contents outline is a list of section anchors under **On this page**. The narrow outline uses a native disclosure with the same label and links. Both appear when the article has section headings. The skip link appears on focus and targets the article's main region.

### Code and tables

Code blocks use inset paper, a thin border, and a `1.6` line height. Shell commands wrap. Other code blocks scroll horizontally when needed. Reference tables use shaded headers and horizontal row rules.

## Do's and Don'ts

- Do identify the current chapter with `aria-current="page"` and the active chapter style.
- Do keep section links within reach above the article on narrow screens.
- Do let shell commands wrap within the article width.
