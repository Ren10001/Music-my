# Offline OCR resources

Only the PC web host loads these resources. All worker/core/language paths are explicitly set to the same loopback origin. No CDN fallback or model download is used at runtime.

- `tesseract.min.js`, `worker.min.js`: official npm `tesseract.js@6.0.1`, Apache-2.0. License and bundled dependency notices are included alongside the files. Source: https://github.com/naptha/tesseract.js
- `core/*.wasm.js`: official npm `tesseract.js-core@6.1.2`, Apache-2.0. These four files embed their WebAssembly payload. Source: https://github.com/naptha/tesseract.js-core
- `lang/eng.traineddata.gz`: official npm `@tesseract.js-data/eng@1.0.0`, `4.0.0_best_int` distribution. Package metadata declares MIT for the wrapper; upstream Tesseract training data is Apache-2.0. Source: https://github.com/naptha/tessdata and https://github.com/tesseract-ocr/tessdata_best

The data package lists Balearica and Jerome Wu as author/contributors. `TESSDATA-LICENSE.txt` contains the upstream Apache license. Model-specific recognition accuracy is not guaranteed; this language data is a printed-text/digit OCR model, not an end-to-end numbered-music model. GuitarToolkit's separate geometry interpreter handles provisional musical marks and requires review.

The npm archives were retrieved with `npm pack --ignore-scripts` at fixed versions. `SHA256SUMS.txt` records the shipped resources. Generated fixtures and users' music images are not included here.
