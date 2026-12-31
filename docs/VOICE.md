# Built-in voice

Talking works on the computer, with no OpenRouter credit. The comparison below was measured on this Linux machine with 4 CPU threads and no graphics card. The audio was British English commands made with a speech synthesiser, not a person in the room. Accuracy on those short commands mattered more than the smallest download.

## Speech to text

| Model | Command errors | Average time | Peak memory | Download |
| --- | --- | --- | --- | --- |
| Whisper tiny.en via whisper.cpp | 6 of 45 words | 0.40 s | 180 MB | 75 MB model plus runtime |
| Whisper base.en via whisper.cpp | 7 of 45 words | 0.76 s | 290 MB | 142 MB model plus runtime |
| Moonshine base English | 8 of 45 words | 0.82 s | 359 MB | 106 MB archive |
| Parakeet TDT 0.6B v2 int8 | 3 of 45 words | 1.50 s cold, 0.27 s once loaded | 739 MB for recognition alone | 460 MB archive, 631 MB unpacked |

Whisper tiny was the fastest and smallest, but it turned "wikipedia" into "wiccupedia" and mangled the GitHub address. Whisper base missed "sign in". Moonshine missed "sign in" and the GitHub address. Parakeet kept the command words and only stumbled on the GitHub account name. It is the default.

Silence made Whisper invent the word "you". Parakeet and Moonshine returned no words. The app also ignores very short presses and quiet recordings before the model runs.

## Spoken replies

The spoken voice is Kokoro 82M multi-language v1.0 at full precision, shipped as model.onnx under the Apache 2.0 licence. The default voice is bf_emma, and Settings offers a curated set of British and American English voices from the same model plus a speed control from 0.7x to 1.5x. The runtime is sherpa-onnx 2.0.4 with the British and American lexicons from the archive. espeak-ng is not included, and neither are its data folder, dictionary folders or Chinese language files.

Replies are cleaned of Markdown and split into sentences before synthesis. Each sentence is made and sent in order, and playback starts as soon as the first sentence arrives. Stopping a job or starting a new reply cancels the remaining sentences.

Piper voices can sound British, but the usual Piper path depends on espeak-ng, which is GPL. That path was not used.

## What leaves the computer

With built-in voice, the recording stays on the computer and is discarded after transcription. The recognised words, as text, and page content still go to OpenRouter and the chosen AI provider. OpenRouter speech remains in Settings and is labelled as paid.
