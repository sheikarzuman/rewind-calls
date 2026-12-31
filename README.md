# Rewind

Say what a phone agent got wrong, out loud. Your complaint becomes the test it has to pass.

**Why not Option 1 or 2:** they ask for one more agent. This is for the person who has to find out why an agent failed, and make sure it does not fail that way again.

## Who it is for

The person at a business who hears the bad call: a clinic manager or a support lead. They know what went wrong but do not write prompts or tests.

## How it works

1. Open the sample call, paste a transcript, or call the agent from the page.
2. Tap the reply that went wrong and say why. If there is one right answer, such as a date, add it.
3. Rewind writes a test and a prompt change. The test must fail the original bad reply, or it is rejected as blind.
4. It goes back to that moment and answers it 5 times with the old prompt and 5 times with the new one.
5. Keep the test. Run every kept test again whenever the prompt changes.

## Run it

You need Node 20 or later. With [Ollama](https://ollama.com) it is free and calls stay on your computer, apart from speech (see below).

    ollama pull qwen3.5:4b
    npm start          # http://localhost:4180
    npm test

For another OpenAI-style service, set these first:

| Setting | Meaning |
|---|---|
| `MODEL_URL` | Address ending in `/v1` |
| `MODEL_NAME` | Model name |
| `MODEL_KEY` | Key. It stays on the server |
| `APP_CODE` | Needed online. Only links ending in `#` and this code work |
| `MODEL_EFFORT` | `none` by default. Set it to empty if the service rejects it |

On Vercel, only `MODEL_NAME` and `APP_CODE` are needed. It uses Vercel's AI Gateway and signs each request itself, so there is no key to store.

To check a prompt in CI with downloaded tests: `node check.js rewind-tests.json prompt.txt`. It exits with 1 if an old failure is back.

## Where things are

| File | Job |
|---|---|
| `public/calls.js` | Reading transcripts, rewinding, exact check, final verdict |
| `lib/api.js` | Every prompt sent to a model, apart from the user's own |
| `lib/model.js` | Talking to the model service |
| `lib/http.js` | Usage limit and request checks |
| `public/app.js`, `public/voice.js` | The page, and speech |
| `local.js`, `api/[route].js` | Entry points for this computer and for Vercel |

## Known limits

- It replays one reply, not the rest of the call. After a different reply, the caller would have said something else, and inventing that would be guessing.
- It works on text. It cannot see problems in the audio, such as a bad accent or a long silence.
- The exact check only looks for the words. "Not the 13th" would pass for "13".
- Without an exact answer, an AI judge decides, and it can be wrong. You can change any mark.
- 5 of 5 is good evidence, not proof.
- Speech recognition needs a browser that supports it, such as Chrome, which may send audio to its maker. Typing always works.
- The usage limit counts per server copy. Set a spending cap at the model provider too.
- Kept tests live in one browser. Download them to share.
