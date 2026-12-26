# Glossbound privacy policy

Last updated: December 26, 2026

Glossbound is a Chrome extension that translates Chinese webnovel chapters and keeps a glossary
for each novel. It has no server and no account. The developer does not receive any of your data.

## What is sent, and where

The first time you open Glossbound, it shows a short version of this policy. It sends nothing and
does not translate until you agree.

When you click **Translate chapter**, Glossbound sends the following to the translation service
you chose in Settings, and to nobody else:

- the text and title of the chapter
- the title of the novel, the first time you translate it
- the glossary terms that appear in the chapter
- your API key for that service, so it accepts the request

When you load the list of models or save your settings, your API key is sent to that service to
check it.

You choose the service: Google Gemini, OpenAI, OpenRouter, DeepSeek, Ollama on your own computer,
or another server whose address you enter. What a service does with the text is covered by its own
privacy policy. Some services may keep it or use it to improve their models, especially on free
plans.

Requests use HTTPS, except to Ollama on your own computer or to a server whose address you enter
with `http://`.

## What is stored on your computer

Glossbound keeps these in your browser's extension storage:

- your settings and API keys. They are not encrypted beyond what your browser and computer provide.
- your novels and glossaries
- up to 500 saved translations, so reopening a chapter is free
- a record of the chapters you translated: address, title, time and number of tokens used
- if you turn on Debug mode, a log of the latest model calls, including parts of the replies

## What Glossbound does not do

- It has no analytics, tracking or advertising.
- It does not sell your data or share it with anyone except the service you chose.
- It does not send a page anywhere unless you ask it to translate. On supported sites, its script
  loads with the page so it can respond when you open the popup.

## Deleting your data

You can delete glossary terms in the glossary, remove an API key in Settings, and clear the debug
log in its own view. Removing Glossbound from Chrome deletes everything it stored. To delete text
already sent to a translation service, contact that service.

## Limited use

Glossbound's use of information it handles follows the
[Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/),
including the Limited Use requirements. Data is used only to translate the chapters you ask for
and keep their terms consistent.

## Changes and questions

Changes to this policy are published on this page with a new date. For questions, open an issue at
<https://github.com/Jacarlos776/Translation-Project/issues>.
