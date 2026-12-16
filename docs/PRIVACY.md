# Wordfinch privacy policy

Last updated: 2026-12-15

Wordfinch has no server and no account, and collects nothing about you: no analytics,
no tracking, no usage statistics. What you do with it stays in your browser unless you
turn on one of the optional features below, each of which says where its data goes.

## What stays in your browser

- Your word statuses (unknown, learning, known, tracked, ignored), settings, installed
  dictionaries and word lists, cards waiting to go to Anki, and translation models are
  kept in the browser's extension storage on your computer.
- The pages you read and the videos you watch are analysed on your computer. Nothing
  about them is sent anywhere by Wordfinch, except by the optional features below.
- The API keys for AI providers (if you add any) are kept in the browser's local
  extension storage, apart from the settings. Web pages can't read them, and they
  aren't synced.

## What Wordfinch downloads

These requests fetch public files. They send nothing about you beyond what any download
does (your IP address and browser version reach the server).

- **Dictionaries and word lists**, when you install them, from their publishers:
  download.wikdict.com, www.mdbg.net (CC-CEDICT), www.edrdg.org (JMdict) and raw.githubusercontent.com
  (jieba, lemmatization-lists, FrequencyWords, complete-hsk-vocabulary).
- **In-browser translation**: the first time it's needed for a language pair, that
  pair's translation model from Mozilla (firefox.settings.services.mozilla.com,
  firefox-settings-attachments.cdn.mozilla.net). Translation then runs on your computer.
- **Video subtitles**: on YouTube, Bilibili, Netflix and Crunchyroll, the subtitle
  tracks of the video you're watching, from that site, as its own player does.

## Optional features that send data

Each is off until you turn it on. In Firefox, turning it on asks for the matching data
permission, which you can take back at any time (Add-ons → Wordfinch → Permissions).

- **AI explanations** (Firefox permission: website content). When you press *Explain*
  on a word, Wordfinch sends the word, the sentence it's in, its dictionary entry and
  the language to the AI provider you chose in the settings, with your own API key for
  it: Anthropic (api.anthropic.com), OpenAI, Google (Gemini), Mistral, DeepSeek,
  OpenRouter, Groq, xAI, or an address you entered. Nothing else from the page is
  sent. That provider's privacy policy and your agreement with it apply (Anthropic's:
  <https://www.anthropic.com/legal/privacy>). With a model on your own computer
  (Ollama, LM Studio), the request goes to that program and nothing leaves the
  computer.
- **Anki through wordfinch-helper** (Firefox permissions: website content,
  authentication information). wordfinch-helper is a separate program on your
  computer. When you log in to AnkiWeb in Wordfinch's settings, your username and
  password go to the helper, which exchanges them with AnkiWeb (or the sync server
  you named) for a sync key; only that key is kept, on your computer. The helper then
  syncs its copy of your Anki collection with AnkiWeb, including the cards Wordfinch
  adds: the word, its meaning, the sentence, the page or video link, and for videos a
  screenshot and the line's audio. AnkiWeb's terms apply: <https://ankiweb.net/account/terms>.
- **Anki through AnkiConnect**. Wordfinch talks to desktop Anki on your own computer
  (127.0.0.1) only. It reads your cards' words and review state and adds cards; Anki
  syncs them with AnkiWeb as it always does.

## Contact

Questions or problems: <https://github.com/fdABB-Gym-Samuel/wordfinch/issues>.
