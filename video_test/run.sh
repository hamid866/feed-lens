#!/bin/bash
# Starts the video test on the GPU server.  bash run.sh            all 20 videos
#                                           bash run.sh --count 1  one video, as a first check
set -euo pipefail
cd "$(dirname "$0")"

# room for the model (about 34 GB) and the Python packages
export HF_HOME="${HF_HOME:-$PWD/hf_cache}"
mkdir -p "$HF_HOME"
if [ ! -d "$HF_HOME/hub/models--Wan-AI--Wan2.2-TI2V-5B-Diffusers" ]; then
  free=$(df -Pk "$HF_HOME" | awk 'NR==2 {print int($4/1024/1024)}')
  if [ "$free" -lt 50 ]; then
    echo "Only $free GB free here. About 50 GB is needed. Ask where large files should go, then run:"
    echo "  HF_HOME=/that/folder bash run.sh"
    exit 1
  fi
fi

if [ ! -f venv/ready ]; then
  echo "Installing the Python packages (first time only) ..."
  python3 -m venv venv
  venv/bin/pip install --upgrade pip
  venv/bin/pip install torch diffusers transformers accelerate ftfy imageio imageio-ffmpeg
  touch venv/ready
fi

venv/bin/python test_videos.py "$@"
