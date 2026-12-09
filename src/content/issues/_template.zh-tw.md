---
title: 範本：這一期的標題
description: 一句話說明這期在講什麼，會成為 meta description 與信件預覽文字。最多 200 字元。
tldr: 選填。一段摘要，會放在信件最上方的灰底區塊，也會顯示在網頁上。
tags:
  - newsletter
publishedAt: 2026-01-01
draft: true
lang: zh-TW
translationKey: template
newsletterSubject: 選填。信件主旨，省略時使用 title
# 有這一行才會寄信。兩個語言檔必須填一樣的時間，寫成台北時區：
# newsletterSendAt: 2026-01-01T11:00:00+08:00
---

這是 `issues` collection 的範本，用來寫「不是部落格文章」的電子報內容：連結整理、短筆記、近況。

複製這兩個檔案（`.zh-tw.md` 與 `.en.md`）、改檔名、改 `translationKey`，然後把 `draft` 改成 `false`。

要寄出這一期，在兩個檔案都加上 `newsletterSendAt`（台北時區，例如 `2026-01-01T11:00:00+08:00`）。沒有這個欄位就只會發布在網站上，不會寄信。時間填不一樣會讓建置失敗。

兩個語言版本都必須存在且共用同一個 `translationKey`，否則建置會失敗——這是 `integrations/validate-translations.mjs` 的檢查。寄送時缺少的語言會被跳過，不會退回另一個語言。

## 可以用的格式

一般的 Markdown 都可以：**粗體**、[連結](https://studiounfolding.cc/)、清單、引用、程式碼。信件的樣式會在建置時自動內嵌。

- 清單項目一
- 清單項目二

> 引用會變成左側有線條的灰字。
