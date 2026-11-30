# AS-D3 spike: streaming STT candidates for the CPU-only VDS (T-one, Vosk).
# Built on the already cached node:24-bookworm (Debian with gcc) to avoid a 4.6 GB pull.
FROM node:24-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends python3-venv python3-dev unzip \
 && rm -rf /var/lib/apt/lists/*
RUN python3 -m venv /venv
ENV PATH=/venv/bin:$PATH
RUN pip install --no-cache-dir "tone @ git+https://github.com/voicekit-team/T-one.git" vosk==0.3.45 numpy
WORKDIR /bench
