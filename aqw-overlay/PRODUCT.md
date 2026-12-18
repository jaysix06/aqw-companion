# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

(A Tauri 2 desktop app on Windows. Its interface is HTML/CSS in WebView2, so web conventions apply, inside small always-on-top windows.)

## Stack

Rust + Tauri 2 backend, TypeScript + React + Vite interface. Chosen by the user.

## Users

One person: the owner, an AdventureQuest Worlds (Classic) player who runs ultra bosses and farms gear. They glance at it while playing, usually mid-fight or between runs, on the same screen as the game.

## Product Purpose

A personal, Dota Plus-style companion beside the AQW game window. It shows boss mechanics and timers, skill combos and enhancement setups per class, where to get items, an offline wiki, and builds ranked from gear the player owns. Success means the player can glance at the side card mid-fight and know what to press and what to watch for, without alt-tabbing to a spreadsheet or the wiki.

## Positioning

It joins the player's own two community guides (Simplified classes guide, Simplified bosses guide), the AQW wiki and their synced inventory and bank in one overlay that sits beside the game. Browser tools like AQW Companion live in a tab; this lives next to the fight.

## Operating Context

- Used while AQW Classic runs in the Artix Games Launcher, windowed or borderless, on Windows.
- The side card is glanced at in a fight; the full panel is opened between fights with Ctrl+Shift+A.
- Gear arrives by a one-click browser sync or a JSON import. Guides download when the player clicks Update.

## Capabilities and Constraints

- Never reads the game's memory or traffic, never sends keys, never plays for the player (Artix's terms). The screen is read only on the quest hotkey: one snapshot of the game window, read on this PC, never stored.
- The player picks the boss and their equipped class; the app can't detect them.
- No "next skill" highlight. The card shows the whole combo as written, with a dropdown of strategies for the chosen class (user decision).
- The side card is always clickable and can dock beside the game window.
- Boss timers start from a hotkey and can be re-synced.

## Brand Commitments

- Must look like it belongs inside AQW: the in-game window language the user pointed to (the Inventory window): ornate gold frame with corner pieces, dark gray body, dense item rows, a red round close button, a red scrollbar. Binding, from the user's screenshot.
- Parchment styling was rejected. Generic web-app styling ("vibe coded", "AI slop") was rejected.

## Evidence on Hand

- Simplified classes guide and Simplified bosses guide (public Google Sheets, no licence stated; personal use with credit).
- AQWikiTools dataset (MIT) and AQW wiki pages (CC BY-SA 3.0).
- No real inventory yet; any owned-gear numbers in mockups are examples and must be labelled.

## Product Principles

1. Glanceable mid-fight: the most important thing reads in under a second.
2. Feels native to AQW, not like a website.
3. Show the source of every guide-based claim.
4. Never automate play.
