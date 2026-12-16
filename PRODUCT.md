# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

People learning a language from real content: web pages, videos with subtitles (YouTube, Bilibili, Netflix,
Crunchyroll, iQIYI, WeTV, Youku, Viki, video files) and song lyrics (Spotify). They read and watch in the
language they learn, look words up as they go, and many review with Anki.

## Product Purpose

A free, open-source browser extension (Firefox and Chromium) that underlines every word by how well the
person knows it, opens a dictionary popup for any word, shows its own interactive subtitles and lyrics with
translations, and syncs word statuses and cards with Anki. Success: reading and watching native content
becomes the study, without switching tools.

## Positioning

Everything runs in the browser, with no account and no server: dictionaries are downloaded from their
sources and built locally, translation runs locally, and Anki is reached through the person's own helper
program or desktop Anki. The core is language-neutral; a language is a pack.

## Operating Context

Wordfinch lives on top of other people's websites and video players: its underlines, popup and subtitles
sit inside pages and players it doesn't control, in any light, any site design, often over moving video.
Its own pages (settings, setup guide, toolbar popup) are visited briefly to configure, install
dictionaries and connect Anki.

## Capabilities and Constraints

- Word statuses: unknown, learning, known, tracked, ignored; each has a configurable underline colour.
- Readings above words (pinyin, furigana); tone colours for tone languages.
- Settings can be locked by system policy (managed storage); colours and font are user-configurable.
- Injected UI uses shadow DOM and must not be styled by, or restyle, the host page.
- Licence: the Unlicense (Mozilla's translation engine stays MPL 2.0).
- Docs and UI stay language-neutral: no language is the default.

## Brand Commitments

- Name: Wordfinch. Logo: "the night finch", a yellow finch (#F5C400, orange beak #F08A24) on a near-black
  tile (#17181C) with letters from several scripts behind it in pink, blue, teal and violet
  (assets/icon/).
- Plain, friendly, precise wording; no hype.

## Evidence on Hand

The extension itself, its README, and the logo in assets/icon/. No testimonials, user counts or press:
don't invent any.

## Product Principles

- The content leads: Wordfinch's marks and popups serve the page or video, never compete with it.
- Local and private by default; say plainly when anything leaves the computer.
- Every language is first-class.
- One clear way to do each thing, with the details one click away.
