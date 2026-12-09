---
title: "Template: the title of this issue"
description: One sentence on what this issue covers. Becomes the meta description and the email preview text. Max 200 characters.
tldr: Optional. A short summary, shown in a grey block at the top of the email and on the web page.
tags:
  - newsletter
publishedAt: 2026-01-01
draft: true
lang: en
translationKey: template
newsletterSubject: Optional. Email subject line; falls back to the title.
# Uncomment to email this issue. Both language files must carry the same
# time, written with the Taipei offset. Without it, nothing is ever sent.
# newsletterSendAt: 2026-01-01T11:00:00+08:00
---

This is the template for the `issues` collection — newsletter content that is *not* a blog post: link roundups, short notes, status updates.

Copy both files (`.zh-tw.md` and `.en.md`), rename them, change the `translationKey`, and set `draft` to `false`.

Both languages must exist and share one `translationKey`, or the build fails — that check lives in `integrations/validate-translations.mjs`. At send time a missing language is skipped rather than falling back to the other one.

## What you can use

Ordinary Markdown: **bold**, [links](https://studiounfolding.cc/), lists, quotes, code. Email styling is inlined automatically at build time.

- List item one
- List item two

> A quote renders as grey text with a rule down the left.
