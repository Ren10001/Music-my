# Bundled Basic Pitch ONNX model

- Upstream: https://github.com/spotify/basic-pitch
- Commit: `fa5997af0a8210982619003269994a1be25eddf3`
- Original path: `basic_pitch/saved_models/icassp_2022/nmp.onnx`
- Download: https://raw.githubusercontent.com/spotify/basic-pitch/fa5997af0a8210982619003269994a1be25eddf3/basic_pitch/saved_models/icassp_2022/nmp.onnx
- Size: 230444 bytes
- SHA-256: `2c3c1d144bfa61ad236e92e169c13535c880469a12a047d4e73451f2c059a0ec`
- License: Apache-2.0; upstream `LICENSE` and `NOTICE` accompany the unmodified model.

Only the model is bundled here, not the upstream Python package or its Python
dependencies. The PC host uses the project's existing ONNX Runtime 1.20.1, with
independently implemented score alignment and editable measure proposals.

Model interface: 22050 Hz mono PCM, 43844-sample windows, 7680-sample overlap;
note/onset outputs follow the pinned upstream `basic_pitch/inference.py` protocol.
The runtime verifies the model hash before loading and never downloads a model.

The upstream model supports multipitch detection but is best suited to one
instrument at a time. It does not identify which instrument/voice is the intended
melody. Accompaniment mode consequently requires listening and explicit adoption.
The integration is a draft correction aid, not a claim of complete transcription.
