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

The spoken voice is Kokoro 82M English, int8, British speaker bf_emma. The runtime is sherpa-onnx 2.0.4 with a British lexicon built from the Misaki dictionaries. espeak-ng is not included. Loading both models took 2.6 s. After that, "Read the page title." transcribed in 0.27 s and a short spoken reply took 1.9 s. With both models loaded, the voice process used about 1.03 GB of memory. In the app, holding to talk starts that load. After release, the recognised words appeared in 1.16 s, and the job then read the page.

Piper voices can sound British, but the usual Piper path depends on espeak-ng, which is GPL. That path was not used.

## What leaves the computer

With built-in voice, the recording stays on the computer and is discarded after transcription. The recognised words, as text, and page content still go to OpenRouter and the chosen AI provider. OpenRouter speech remains in Settings and is labelled as paid.
